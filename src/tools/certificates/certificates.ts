import 'reflect-metadata';
import {
  AuthorityInfoAccessExtension,
  AuthorityKeyIdentifierExtension,
  BasicConstraintsExtension,
  GeneralNames,
  SubjectAlternativeNameExtension,
  SubjectKeyIdentifierExtension,
  X509Certificate,
} from '@peculiar/x509';
import type { PublicKey } from '@peculiar/x509';

type Certificate = Awaited<ReturnType<typeof readCertificate>>;

type Issuer
  = | { kind: 'linked'; certificate: Certificate }
    | { kind: 'self-signed' | 'missing' | 'unverified' | 'ambiguous' };

export interface CertificateChain {
  certificates: Certificate[];
  ending: Exclude<Issuer['kind'], 'linked'> | 'cycle';
}

function formatFingerprint(data: ArrayBuffer) {
  return Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');
}

const curveBits = new Map([
  ['K-256', 256], ['P-256', 256], ['P-384', 384], ['P-521', 521],
  ['Ed25519', 256], ['Ed448', 456], ['X25519', 256], ['X448', 448],
]);

async function getPublicKeyBits(key: PublicKey) {
  const { algorithm } = key;
  if (algorithm.name === 'RSASSA-PKCS1-v1_5' || algorithm.name === 'RSA-PSS') {
    const imported = (await key.export().catch(() => undefined))?.algorithm;
    if (imported && 'modulusLength' in imported && typeof imported.modulusLength === 'number') {
      return imported.modulusLength;
    }
  }
  const curve = 'namedCurve' in algorithm ? algorithm.namedCurve : algorithm.name;
  return typeof curve === 'string' ? curveBits.get(curve) : undefined;
}

async function readCertificate(pemBody: string, index: number) {
  try {
    const base64 = pemBody.replace(/\s/g, '');
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(base64)) {
      throw new Error('Invalid base64');
    }

    const x509 = new X509Certificate(Uint8Array.from(atob(base64), character => character.charCodeAt(0)));
    const fingerprint = formatFingerprint(await x509.getThumbprint('SHA-256'));
    const names = x509.getExtension(SubjectAlternativeNameExtension)?.names.items ?? [];
    const authority = x509.getExtension(AuthorityKeyIdentifierExtension);
    const authorityNames = authority?.certId?.name;
    const authorityIssuers = authorityNames instanceof GeneralNames
      ? authorityNames
      : authorityNames && new GeneralNames(authorityNames);
    const signature: Algorithm & { hash?: Algorithm } = x509.signatureAlgorithm;
    const publicKey = x509.publicKey;
    const { subject, issuer, serialNumber } = x509;
    return {
      x509,
      subject,
      issuer,
      serialNumber,
      notBefore: x509.notBefore.toISOString(),
      notAfter: x509.notAfter.toISOString(),
      fingerprint,
      names,
      ocspUrls: [...new Set(x509.getExtension(AuthorityInfoAccessExtension)?.ocsp.filter(name => name.type === 'url').map(name => name.value))],
      label: x509.subjectName.getField('CN')[0] ?? (subject || names[0]?.value || '无主题名称'),
      isCa: x509.getExtension(BasicConstraintsExtension)?.ca ?? false,
      keyId: x509.getExtension(SubjectKeyIdentifierExtension)?.keyId,
      authorityKeyId: authority?.keyId,
      authoritySerial: authority?.certId?.serialNumber.replace(/^00(?=[89a-f])/i, ''),
      authorityIssuers: authorityIssuers?.items.filter(name => name.type === 'dn').map(name => name.value) ?? [],
      signatureAlgorithm: signature.hash ? `${signature.name} / ${signature.hash.name}` : signature.name,
      publicKeyAlgorithm: publicKey.algorithm.name,
      publicKeyBits: await getPublicKeyBits(publicKey),
      publicKeyPem: publicKey.toString('pem'),
    };
  }
  catch {
    throw new Error(`第 ${index + 1} 张证书无法解析，请检查 PEM 内容。`);
  }
}

async function findIssuer(certificate: Certificate, candidates: Certificate[]): Promise<Issuer> {
  const { x509, authorityKeyId, authoritySerial, authorityIssuers } = certificate;
  if (x509.subject === x509.issuer && await x509.verify({ signatureOnly: true }).catch(() => false)) {
    return { kind: 'self-signed' };
  }

  const others = candidates.filter(candidate => candidate !== certificate);
  if (others.length === 0) {
    return { kind: 'missing' };
  }

  const verified: Certificate[] = [];
  for (const candidate of others) {
    if (
      (authorityKeyId && candidate.keyId && authorityKeyId !== candidate.keyId)
      || (authoritySerial && authoritySerial !== candidate.serialNumber)
      || (authorityIssuers.length && !authorityIssuers.includes(candidate.issuer))
    ) {
      continue;
    }
    if (await x509.verify({ publicKey: candidate.x509.publicKey, signatureOnly: true }).catch(() => false)) {
      verified.push(candidate);
      if (verified.length > 1) {
        return { kind: 'ambiguous' };
      }
    }
  }
  return verified[0] ? { kind: 'linked', certificate: verified[0] } : { kind: 'unverified' };
}

export async function parseCertificateChains(input: string) {
  const pemPattern = /-----BEGIN CERTIFICATE-----([^-]*)-----END CERTIFICATE-----/g;
  const ocspPattern = /-----BEGIN OCSP RESPONSE-----([^-]*)-----END OCSP RESPONSE-----/g;
  const blocks = [...input.matchAll(pemPattern)];
  if (input.includes('-----BEGIN CERTIFICATE-----') && input.replace(pemPattern, '').replace(ocspPattern, '').trim()) {
    throw new Error('仅可导入完整的 PEM 证书块，请检查证书的起止标记和多余内容。');
  }
  if (blocks.length === 0) {
    throw new Error('请输入或选择 PEM 格式的 X.509 证书，证书应以 BEGIN CERTIFICATE 开头。');
  }
  if (!globalThis.isSecureContext) {
    throw new Error('请通过 HTTPS 或在本机打开页面，以使用浏览器的签名检查功能。');
  }

  const parsed = await Promise.all(blocks.map((block, index) => readCertificate(block[1], index)));
  const certificates = [...new Map(parsed.map(certificate => [certificate.fingerprint, certificate])).values()];
  const subjects = new Map<string, Certificate[]>();
  for (const certificate of certificates) {
    const { subject } = certificate;
    const matching = subjects.get(subject) ?? [];
    matching.push(certificate);
    subjects.set(subject, matching);
  }

  const issuers = new Map<Certificate, Issuer>();
  const linkedIssuers = new Set<Certificate>();
  for (const certificate of certificates) {
    const issuer = await findIssuer(certificate, subjects.get(certificate.issuer) ?? []);
    issuers.set(certificate, issuer);
    if (issuer.kind === 'linked') {
      linkedIssuers.add(issuer.certificate);
    }
  }

  const shown = new Set<Certificate>();
  function followChain(start: Certificate): CertificateChain {
    const path = new Set<Certificate>();
    let current = start;
    while (!path.has(current)) {
      path.add(current);
      shown.add(current);
      const issuer = issuers.get(current);
      if (issuer?.kind !== 'linked') {
        return { certificates: [...path], ending: issuer?.kind ?? 'missing' };
      }
      current = issuer.certificate;
    }
    return { certificates: [...path], ending: 'cycle' };
  }

  const chains = certificates.filter(certificate => !linkedIssuers.has(certificate)).map(followChain);
  for (const certificate of certificates) {
    if (!shown.has(certificate)) {
      chains.push(followChain(certificate));
    }
  }
  const ocspResponses = [...input.matchAll(ocspPattern)].flatMap((block) => {
    try {
      return [Uint8Array.from(atob(block[1]), character => character.charCodeAt(0)).buffer];
    }
    catch {
      return [];
    }
  });
  return { chains, count: certificates.length, ocspResponses };
}
