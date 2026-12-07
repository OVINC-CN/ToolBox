export function makeDownloadCommand(input: string) {
  const endpoint = /^([^:\s/\\@?#%]+)(?::([0-9]{1,5}))?$/u.exec(input.trim());
  if (!endpoint) {
    return '';
  }

  const port = Number(endpoint[2] || 443);
  let hostname: string;
  try {
    hostname = new URL(`https://${endpoint[1]}`).hostname.replace(/\.$/, '');
  }
  catch {
    return '';
  }
  const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (
    !hostname
    || hostname.length > 253
    || !hostname.split('.').every(label => dnsLabel.test(label))
    || port < 1
    || port > 65535
  ) {
    return '';
  }

  // Keep the full hostname within the 255-byte filename limit.
  const filename = hostname.length <= 251 ? `${hostname}.pem` : hostname;

  return String.raw`(
  tls_dir=$(mktemp -d) || exit 1
  trap 'rm -rf "$tls_dir"' EXIT
  openssl s_client -showcerts \
    -connect '${hostname}:${port}' -servername '${hostname}' </dev/null |
    awk '/^-----BEGIN CERTIFICATE-----$/, /^-----END CERTIFICATE-----$/' > "$tls_dir/chain.pem"
  [ -s "$tls_dir/chain.pem" ] || exit 1
  cat "$tls_dir/chain.pem" >| './${filename}'
)`;
}
