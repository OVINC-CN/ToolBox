import 'reflect-metadata';
import { AsnConvert, OctetString } from '@peculiar/asn1-schema';
import { AlgorithmIdentifier, Certificate as AsnCertificate, SubjectPublicKeyInfo } from '@peculiar/asn1-x509';
import { BasicOCSPResponse, CertID, OCSPRequest, OCSPResponse, OCSPResponseStatus, Request, TBSRequest, id_pkix_ocsp_basic } from '@peculiar/asn1-ocsp';
import { AlgorithmProvider, AsnEcSignatureFormatter, ExtendedKeyUsage, ExtendedKeyUsageExtension, KeyUsageFlags, KeyUsagesExtension, Name, X509Certificate } from '@peculiar/x509';
import type { CertificateChain } from './certificates';

type Certificate = CertificateChain['certificates'][number];

const algorithmProvider = new AlgorithmProvider();
const ecSignatureFormatter = new AsnEcSignatureFormatter();

function sameBytes(a: ArrayBuffer, b: ArrayBuffer) {
  const right = new Uint8Array(b);
  return a.byteLength === right.length && new Uint8Array(a).every((byte, index) => byte === right[index]);
}

async function getKeyHash(certificate: X509Certificate) {
  const key = AsnConvert.parse(certificate.publicKey.rawData, SubjectPublicKeyInfo);
  return await crypto.subtle.digest('SHA-1', key.subjectPublicKey);
}

async function makeCertID(certificate: X509Certificate, issuer: X509Certificate) {
  const { tbsCertificate } = AsnConvert.parse(certificate.rawData, AsnCertificate);
  const [name, key] = await Promise.all([
    crypto.subtle.digest('SHA-1', AsnConvert.serialize(tbsCertificate.issuer)),
    getKeyHash(issuer),
  ]);
  return new CertID({
    hashAlgorithm: new AlgorithmIdentifier({ algorithm: '1.3.14.3.2.26', parameters: null }),
    issuerNameHash: new OctetString(name),
    issuerKeyHash: new OctetString(key),
    serialNumber: tbsCertificate.serialNumber,
  });
}

async function verifySignature(response: BasicOCSPResponse, issuer: X509Certificate) {
  const { tbsResponseData, tbsResponseDataRaw } = response;
  if (!tbsResponseDataRaw) {
    return false;
  }

  const { responderID, producedAt } = tbsResponseData;
  const signedAt = producedAt.getTime();
  const responders = [issuer, ...(response.certs ?? []).map(certificate => new X509Certificate(certificate))];
  const responderName = responderID.byName && new Name(responderID.byName).toString();
  const algorithm = algorithmProvider.toWebAlgorithm(response.signatureAlgorithm);
  for (const signer of responders) {
    const matches = responderID.byKey
      ? sameBytes(responderID.byKey.buffer, await getKeyHash(signer))
      : responderName === signer.subject;
    if (!matches) {
      continue;
    }

    if (signer !== issuer) {
      const usages = signer.getExtension(ExtendedKeyUsageExtension)?.usages;
      const keyUsage = signer.getExtension(KeyUsagesExtension);
      if (
        signer.issuer !== issuer.subject
        || !usages?.includes(ExtendedKeyUsage.ocspSigning)
        || (keyUsage && !(keyUsage.usages & KeyUsageFlags.digitalSignature))
        || !(signer.notBefore.getTime() <= signedAt && signedAt <= signer.notAfter.getTime())
        || !await signer.verify({ publicKey: issuer.publicKey, signatureOnly: true }).catch(() => false)
      ) {
        continue;
      }
    }

    try {
      const keyAlgorithm = { ...signer.publicKey.algorithm, ...algorithm };
      const signature = ecSignatureFormatter.toWebSignature(keyAlgorithm, response.signature) ?? response.signature;
      const key = await signer.publicKey.export(keyAlgorithm, ['verify']);
      if (await crypto.subtle.verify(algorithm, key, signature, tbsResponseDataRaw)) {
        return true;
      }
    }
    catch {
      continue;
    }
  }
  return false;
}

async function readResponse(data: ArrayBuffer, id: CertID, issuer: X509Certificate) {
  const { responseStatus, responseBytes } = AsnConvert.parse(data, OCSPResponse);
  if (responseStatus !== OCSPResponseStatus.successful || responseBytes?.responseType !== id_pkix_ocsp_basic) {
    return;
  }
  const basic = AsnConvert.parse(responseBytes.response.buffer, BasicOCSPResponse);
  const { producedAt, responses, responseExtensions } = basic.tbsResponseData;
  const now = Date.now();
  if (!(producedAt.getTime() <= now) || responseExtensions?.some(extension => extension.critical)) {
    return;
  }

  const matching = responses.filter(({ certID }) => certID.hashAlgorithm.algorithm === id.hashAlgorithm.algorithm
    && sameBytes(certID.issuerNameHash.buffer, id.issuerNameHash.buffer)
    && sameBytes(certID.issuerKeyHash.buffer, id.issuerKeyHash.buffer)
    && sameBytes(certID.serialNumber, id.serialNumber));
  if (matching.length !== 1) {
    return;
  }
  const [record] = matching;
  const expiresAt = record.nextUpdate?.getTime();
  if (!(record.thisUpdate.getTime() <= now && expiresAt && expiresAt > now)
    || record.singleExtensions?.some(extension => extension.critical)) {
    return;
  }
  if (await verifySignature(basic, issuer)) {
    const revokedAt = record.certStatus.revoked?.revocationTime.getTime();
    if (revokedAt !== undefined && revokedAt <= now) {
      return true;
    }
    if (record.certStatus.good === null) {
      return false;
    }
  }
}

function responderUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  }
  catch {
    return;
  }
  if (
    url.protocol !== 'https:'
    || url.username || url.password || url.hash
    || !/\.[a-z][a-z0-9-]*\.?$/i.test(url.hostname)
    || /\.(?:localhost|local|internal|home\.arpa)\.?$/i.test(url.hostname)
  ) {
    return;
  }
  return url;
}

async function queryResponder(url: URL, request: ArrayBuffer, signal: AbortSignal) {
  const encoded = encodeURIComponent(btoa(String.fromCharCode(...new Uint8Array(request))));
  const getUrl = new URL(url);
  getUrl.pathname = `${getUrl.pathname.replace(/\/$/, '')}/${encoded}`;
  const useGet = getUrl.href.length <= 255;
  const response = await fetch(useGet ? getUrl : url, {
    method: useGet ? 'GET' : 'POST',
    headers: useGet
      ? { Accept: 'application/ocsp-response' }
      : {
        'Accept': 'application/ocsp-response',
        'Content-Type': 'application/ocsp-request',
      },
    body: useGet ? undefined : request,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  });
  if (!response.ok || !response.body || !/^application\/ocsp-response\s*(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
    await response.body?.cancel();
    return;
  }

  let size = 0;
  const limited = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > 1_048_576) {
        throw new Error('OCSP response exceeds size limit');
      }
      controller.enqueue(chunk);
    },
  }));
  return await new Response(limited).arrayBuffer();
}

async function isRevoked(certificate: Certificate, issuer: Certificate, embedded: ArrayBuffer[], signal: AbortSignal) {
  if (!issuer.isCa || (certificate.ocspUrls.length === 0 && embedded.length === 0)) {
    return false;
  }
  const id = await makeCertID(certificate.x509, issuer.x509);
  for (const response of embedded) {
    const status = await readResponse(response, id, issuer.x509).catch(() => undefined);
    if (status !== undefined) {
      return status;
    }
  }
  const request = AsnConvert.serialize(new OCSPRequest({ tbsRequest: new TBSRequest({ requestList: [new Request({ reqCert: id })] }) }));
  for (const address of certificate.ocspUrls) {
    const url = responderUrl(address);
    if (!url || signal.aborted) {
      continue;
    }
    try {
      const data = await queryResponder(url, request, signal);
      const status = data && await readResponse(data, id, issuer.x509);
      if (status !== undefined) {
        return status;
      }
    }
    catch {
      continue;
    }
  }
  return false;
}

export async function checkRevocations(chains: CertificateChain[], embedded: ArrayBuffer[], signal: AbortSignal) {
  const checks = new Map<string, Promise<boolean>>();
  for (const { certificates } of chains) {
    for (let index = 1; index < certificates.length; index++) {
      const certificate = certificates[index - 1];
      if (!checks.has(certificate.fingerprint)) {
        checks.set(certificate.fingerprint, isRevoked(certificate, certificates[index], embedded, signal).catch(() => false));
      }
    }
  }
  const revoked = await Promise.all([...checks].map(async ([fingerprint, check]) => await check ? [fingerprint] : []));
  return new Set(revoked.flat());
}
