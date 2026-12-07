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

  return String.raw`(
  tls_dir=$(mktemp -d) || exit 1
  trap 'rm -rf "$tls_dir"' EXIT
  openssl s_client -showcerts \
    -connect '${hostname}:${port}' -servername '${hostname}' </dev/null |
    awk '/^-----BEGIN CERTIFICATE-----$/, /^-----END CERTIFICATE-----$/' > "$tls_dir/chain.pem"
  [ -s "$tls_dir/chain.pem" ] || exit 1
  cat "$tls_dir/chain.pem" >| ./certificate-chain.pem || exit 1
  : > "$tls_dir/status.pem"

  awk -v dir="$tls_dir" '
    /^-----BEGIN CERTIFICATE-----$/ { file = dir "/" ++n ".pem" }
    file != "" { print > file }
    /^-----END CERTIFICATE-----$/ { close(file); file = "" }
  ' "$tls_dir/chain.pem"
  index=1
  while [ -f "$tls_dir/$((index + 1)).pem" ]; do
    cert="$tls_dir/$index.pem"
    index=$((index + 1))
    issuer="$tls_dir/$index.pem"
    url=$(openssl x509 -in "$cert" -noout -ocsp_uri | awk '/^https?:\/\// { print; exit }')
    [ -n "$url" ] || continue
    response="$tls_dir/$index.der"
    openssl ocsp -issuer "$issuer" -cert "$cert" \
      -no_nonce -reqout "$tls_dir/request.der" >/dev/null 2>&1 || continue
    encoded=$(openssl base64 -A -in "$tls_dir/request.der" | sed 's|+|%2B|g; s|/|%2F|g; s|=|%3D|g')
    [ -n "$encoded" ] || continue
    request_url=$(printf '%s\n' "$url" | awk -v id="$encoded" '
      {
        query = index($0, "?")
        path = query ? substr($0, 1, query - 1) : $0
        sub(/\/$/, "", path)
        printf "%s/%s%s", path, id, query ? substr($0, query) : ""
      }
    ')
    set -- --url "$request_url"
    if [ "$(printf '%s' "$request_url" | wc -c)" -gt 255 ]; then
      set -- --url "$url" --header 'Content-Type: application/ocsp-request' --data-binary "@$tls_dir/request.der"
    fi
    curl -q -fsS --globoff --max-time 6 --max-filesize 1048576 --proto '=http,https' \
      --header 'Accept: application/ocsp-response' --output "$response" "$@" || continue
    openssl ocsp -respin "$response" -noverify >/dev/null 2>&1 || continue
    {
      printf '%s\n' '-----BEGIN OCSP RESPONSE-----'
      openssl base64 -in "$response"
      printf '%s\n' '-----END OCSP RESPONSE-----'
    } >> "$tls_dir/status.pem"
  done
  cat "$tls_dir/chain.pem" "$tls_dir/status.pem" >| ./certificate-chain-with-ocsp.pem
)`;
}
