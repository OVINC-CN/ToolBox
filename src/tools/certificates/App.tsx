import { useEffect, useState } from 'react';
import Icon from '../../components/Icon';
import { parseCertificateChains } from './certificates';
import type { CertificateChain } from './certificates';
import { makeDownloadCommand } from './download';
import { checkRevocations } from './ocsp';

type Inspection = Awaited<ReturnType<typeof parseCertificateChains>> & { checkedAt: number };

function CopyButton({ label, value }: { label: string; value: string }) {
  const [message, setMessage] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('已复制');
    }
    catch {
      setMessage('复制失败，请手动选择文本。');
    }
  }

  return (
    <div className="cert-copy">
      <button type="button" onClick={() => { void copy(); }}>
        <Icon name="copy" />
        {label}
      </button>
      <span role="status">{message}</span>
    </div>
  );
}

function DownloadCommand() {
  const [domain, setDomain] = useState('');
  const command = makeDownloadCommand(domain);
  const invalid = Boolean(domain.trim() && !command);

  return (
    <section className="cert-panel" aria-labelledby="cert-download-heading">
      <h2 id="cert-download-heading">下载网站证书链</h2>
      <p id="cert-domain-help">输入目标域名，端口默认为 443。在 macOS 或 Linux 终端运行生成的命令，需有 OpenSSL 和 curl。</p>
      <label className="cert-domain-label" htmlFor="cert-domain">域名</label>
      <input
        id="cert-domain"
        type="text"
        placeholder="example.com 或 example.com:8443"
        value={domain}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-invalid={invalid}
        aria-describedby={invalid ? 'cert-domain-help cert-domain-error' : 'cert-domain-help'}
        onChange={(event) => { setDomain(event.target.value); }}
      />
      {invalid && <p id="cert-domain-error" role="alert">请输入有效域名，可附加 1 到 65535 的端口。</p>}
      {command && (
        <div className="cert-command">
          <pre><code>{command}</code></pre>
          <CopyButton key={command} label="复制命令" value={command} />
        </div>
      )}
      <p>
        命令将网站发送的所有证书保存到当前目录的
        <code>certificate-chain.pem</code>
        。导入
        <code>certificate-chain-with-ocsp.pem</code>
        可一并读取命令取得的 OCSP 响应。输出会覆盖已有同名文件。
      </p>
    </section>
  );
}

function formatDate(date: string) {
  return date.slice(0, 19).replace('T', ' ') + ' UTC';
}

function CertificateDetails({ certificate, checkedAt, initiallyOpen, ending, revoked }: {
  certificate: CertificateChain['certificates'][number];
  checkedAt: number;
  initiallyOpen: boolean;
  ending?: CertificateChain['ending'];
  revoked: boolean;
}) {
  const { names, label, isCa, signatureAlgorithm, fingerprint, publicKeyAlgorithm, publicKeyPem } = certificate;
  const kind = ending === 'self-signed' ? (isCa ? '根证书' : '自签名证书') : (isCa ? '中间证书' : '站点证书');
  const remainingDays = Math.ceil((Date.parse(certificate.notAfter) - checkedAt) / 86_400_000);
  const expiry = remainingDays <= 0 ? '已过期' : remainingDays === 1 ? '1 天内过期' : `${remainingDays} 天后过期`;
  const keyAlgorithm = certificate.publicKeyBits ? `${publicKeyAlgorithm} ${certificate.publicKeyBits} bit` : publicKeyAlgorithm;

  return (
    <details className="cert-item" open={initiallyOpen}>
      <summary>
        <Icon name="chevron" />
        <span className="cert-summary-title">
          <span className="cert-subject">{label}</span>
          <span className="cert-tags">
            <time className="cert-tag cert-expiry" dateTime={certificate.notAfter} data-danger={remainingDays <= 0}>{expiry}</time>
            {revoked && <span className="cert-tag" data-danger="true">已吊销</span>}
          </span>
        </span>
        <span className="cert-kind">{kind}</span>
      </summary>
      <dl className="cert-fields">
        {ending === 'ambiguous' && (
          <>
            <dt>签发关系</dt>
            <dd>存在多个匹配的签发者</dd>
          </>
        )}
        <dt>主题</dt>
        <dd>{certificate.subject || '未设置'}</dd>
        <dt>签发者</dt>
        <dd>{certificate.issuer || '未设置'}</dd>
        <dt>有效期</dt>
        <dd>
          <time dateTime={certificate.notBefore}>{formatDate(certificate.notBefore)}</time>
          {' '}
          至
          {' '}
          <time dateTime={certificate.notAfter}>{formatDate(certificate.notAfter)}</time>
        </dd>
        <dt>序列号</dt>
        <dd>{certificate.serialNumber.toUpperCase()}</dd>
        <dt>主题备用名称（SAN）</dt>
        <dd>
          {names.length > 0
            ? (
              <ul>
                {names.map((name, index) => (
                  <li key={index}>
                    {name.type.toUpperCase()}
                    {' '}
                    {name.value}
                  </li>
                ))}
              </ul>
            )
            : '无可显示的名称'}
        </dd>
        <dt>签名算法</dt>
        <dd>{signatureAlgorithm}</dd>
        <dt>SHA-256 指纹</dt>
        <dd>{fingerprint}</dd>
        <dt>公钥算法</dt>
        <dd>{keyAlgorithm}</dd>
        {certificate.ocspUrls.length > 0 && (
          <>
            <dt>OCSP 地址</dt>
            <dd>
              <ul>
                {certificate.ocspUrls.map(url => <li key={url}>{url}</li>)}
              </ul>
            </dd>
          </>
        )}
        <dt>公钥 PEM</dt>
        <dd>
          <pre><code>{publicKeyPem}</code></pre>
          <CopyButton label="复制公钥" value={publicKeyPem} />
        </dd>
      </dl>
    </details>
  );
}

function CertificateResults({ result }: { result: Inspection }) {
  const [revoked, setRevoked] = useState(() => new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    void checkRevocations(result.chains, result.ocspResponses, controller.signal).then((status) => {
      if (!controller.signal.aborted) {
        setRevoked(status);
      }
    });
    return () => {
      controller.abort();
    };
  }, [result]);

  return (
    <section className="cert-panel cert-results" aria-labelledby="cert-results-heading">
      <h2 id="cert-results-heading">证书链</h2>
      <p>{`已解析 ${result.count} 张证书。选择任一层查看详情。`}</p>
      {result.chains.map(({ certificates, ending }) => (
        <ol className="cert-chain" key={certificates[0].fingerprint}>
          {certificates.map((certificate, index) => (
            <li key={certificate.fingerprint}>
              <CertificateDetails
                certificate={certificate}
                checkedAt={result.checkedAt}
                initiallyOpen={index === 0}
                ending={index === certificates.length - 1 ? ending : undefined}
                revoked={revoked.has(certificate.fingerprint)}
              />
            </li>
          ))}
        </ol>
      ))}
    </section>
  );
}

export default function App() {
  const [pem, setPem] = useState('');
  const [result, setResult] = useState<Inspection>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function parse(source: string | File) {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const text = typeof source === 'string'
        ? source
        : await source.text().catch(() => {
          throw new Error('无法读取所选文件，请重新选择。');
        });
      setPem(text);
      const parsed = await parseCertificateChains(text);
      setResult({ ...parsed, checkedAt: Date.now() });
    }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : '解析证书失败。');
    }
    finally {
      setBusy(false);
    }
  }

  return (
    <main className="cert-tool">
      <section className="cert-panel" aria-labelledby="cert-import-heading">
        <h2 id="cert-import-heading"><label htmlFor="cert-pem">导入 PEM 证书</label></h2>
        <p id="cert-input-help">粘贴或选择本地 PEM 证书。浏览器在本地解析证书，并检查可读取的 OCSP 响应。</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void parse(pem);
          }}
        >
          <textarea
            id="cert-pem"
            placeholder="-----BEGIN CERTIFICATE-----"
            value={pem}
            disabled={busy}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cert-input-help cert-input-error' : 'cert-input-help'}
            onChange={(event) => {
              setPem(event.target.value);
              setResult(undefined);
              setError('');
            }}
          />
          <div className="cert-actions">
            <button type="submit" className="primary-button" disabled={busy || !pem.trim()}>
              {busy ? '正在解析…' : '解析证书'}
            </button>
            <input
              type="file"
              aria-label="选择本地 PEM 文件"
              accept=".pem,.crt,.cer,application/x-pem-file,text/plain"
              disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) {
                  void parse(file);
                }
              }}
            />
          </div>
          {error && <p id="cert-input-error" role="alert">{error}</p>}
        </form>
      </section>

      <DownloadCommand />

      <span className="cert-announcement" role="status">
        {busy ? '正在解析证书。' : result && `已解析 ${result.count} 张证书。`}
      </span>
      {result && <CertificateResults result={result} />}
    </main>
  );
}

export { default as styles } from './styles.css?inline';
