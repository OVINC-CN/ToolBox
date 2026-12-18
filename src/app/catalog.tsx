import { lazy } from 'react';
import type { ComponentType } from 'react';

export function lazyPage(load: () => Promise<{ default: ComponentType; styles: string }>) {
  return lazy(async () => {
    const { default: Component, styles } = await load();
    function Page() {
      return (
        <>
          <style>{styles}</style>
          <Component />
        </>
      );
    }
    return { default: Page };
  });
}

const entries = [
  {
    id: 'unix',
    pageTitle: 'TIME · Unix 时间戳转换',
    pageDescription: '在 Unix 时间戳、日期时间字符串与全球时区之间快速双向转换。',
    Page: lazyPage(() => import('../tools/unix/App')),
    title: 'Unix 时间戳',
    description: '在日期时间与 Unix 时间戳之间转换。',
    kind: 'clock',
    tone: 'dark',
  },
  {
    id: 'uuid',
    pageTitle: 'UUID Lab · UUID 生成与字段解读',
    pageDescription: '生成 UUID v1、v4、v6、v7，在真实 UUID 下方直接看懂时间戳、随机数、版本、变体和节点标识。支持批量生成与复制，全部在浏览器本地完成。',
    Page: lazyPage(() => import('../tools/uuid/App')),
    title: 'UUID 生成',
    description: '生成 UUID v1、v4、v6、v7 并查看字段。',
    kind: 'uuid',
    tone: 'orange',
  },
  {
    id: 'json',
    pageTitle: 'JSON Studio · JSON 格式化',
    pageDescription: '在浏览器中格式化、编辑、折叠和压缩 JSON，实时定位语法错误。',
    Page: lazyPage(() => import('../tools/json/App')),
    title: 'JSON 格式化',
    description: '格式化、编辑、折叠 JSON，定位语法错误。',
    kind: 'json',
    tone: 'light',
  },
  {
    id: 'cidr',
    pageTitle: 'IP CIDR · IP 网段转换',
    pageDescription: '在浏览器本地完成 IPv4、IPv6 与 CIDR 网段的双向换算。',
    Page: lazyPage(() => import('../tools/cidr/App')),
    title: 'IP 网段转换',
    description: '查询 IP 所属网段，按 CIDR 列出地址。',
    kind: 'cidr',
    tone: 'orange',
  },
  {
    id: 'urlencode',
    pageTitle: 'URL 编解码 · Tool Box',
    pageDescription: '在浏览器本地使用 URI 组件规则即时进行 URL 编码与解码。',
    Page: lazyPage(() => import('../tools/urlencode/App')),
    title: 'URL 编解码',
    description: '在文本与 URL 编码之间即时转换。',
    kind: 'url',
    tone: 'dark',
  },
  {
    id: 'regex',
    pageTitle: '正则可视化 · Tool Box',
    pageDescription: '在浏览器中查看正则表达式结构、匹配范围与捕获组。',
    Page: lazyPage(() => import('../tools/regex/App')),
    title: '正则可视化',
    description: '查看正则表达式的结构、匹配结果与捕获组。',
    kind: 'regex',
    tone: 'light',
  },
  {
    id: 'certificates',
    pageTitle: '证书链解析 · Tool Box',
    pageDescription: '在浏览器本地解析 PEM 证书链，逐层查看有效期、指纹与公钥。',
    Page: lazyPage(() => import('../tools/certificates/App')),
    title: '证书链解析',
    description: '查看 TLS 证书链的层级、有效期、指纹和公钥。',
    kind: 'certificates',
    tone: 'dark',
  },
  {
    id: 'diff',
    pageTitle: '文本对比 · Tool Box',
    pageDescription: '在浏览器本地对比两段文本差异，支持 GitHub 风格分栏与统一视图及行内高亮。',
    Page: lazyPage(() => import('../tools/diff/App')),
    title: '文本对比',
    description: '对比两段文本差异，支持分栏与 GitHub Diff 高亮。',
    kind: 'diff',
    tone: 'orange',
  },
] as const;

export const tools = entries.map(entry => ({
  ...entry,
  url: `/${entry.id}/`,
}));
