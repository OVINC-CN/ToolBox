import { createTwoFilesPatch, diffArrays } from 'diff';

export interface DiffOptions {
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  contextLines: number;
}

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  type: 'equal' | 'delete' | 'insert';
  oldLine: number | null;
  newLine: number | null;
  text: string;
  segments?: DiffSegment[];
  changeGroup: number | null;
}

export interface SplitRow {
  kind: 'equal' | 'change';
  left: DiffLine | null;
  right: DiffLine | null;
  changeGroup: number | null;
}

export interface DiffGapBlock {
  kind: 'gap';
  id: number;
  startIndex: number;
  endIndex: number;
  hiddenCount: number;
  hunkHeader: string | null;
}

export interface DiffLinesBlock {
  kind: 'lines';
  id: number;
  hunkHeader: string | null;
  lines: DiffLine[];
  splitRows: SplitRow[];
}

export type DisplayBlock = DiffGapBlock | DiffLinesBlock;

export type DiffstatSquare = 'add' | 'del' | 'neutral';

export interface DiffResult {
  empty: boolean;
  identical: boolean;
  lineEndingOnly: boolean;
  filteredIdentical: boolean;
  added: number;
  removed: number;
  unchanged: number;
  changeGroups: number;
  diffstat: DiffstatSquare[];
  lines: DiffLine[];
  allSplitRows: SplitRow[];
  blocks: DisplayBlock[];
  patch: string;
}

export const SAMPLE_ORIGINAL = `# Gateway Service Configuration
service: api-gateway
version: 2.3.1
environment: production

server:
  host: 0.0.0.0
  port: 8080
  read_timeout: 15s
  write_timeout: 30s
  max_connections: 2048

logging:
  level: info
  format: text
  output: stdout

metrics:
  enabled: true
  path: /metrics
  port: 9090
  interval: 15s

healthcheck:
  path: /healthz
  timeout: 2s
  interval: 10s
  retries: 3

cache:
  enabled: true
  driver: memory
  ttl: 300s
  prefix: "gw:v2:"

security:
  cors_origins:
    - https://console.example.com
    - https://admin.example.com
  rate_limit: 120/min
  strict_transport: true`;

export const SAMPLE_MODIFIED = `# Gateway Service Configuration
service: api-gateway
version: 2.4.0
environment: production

server:
  host: 0.0.0.0
  port: 8443
  tls: true
  read_timeout: 20s
  write_timeout: 30s
  max_connections: 4096

logging:
  level: info
  format: json
  output: stdout

metrics:
  enabled: true
  path: /metrics
  port: 9090
  interval: 15s

healthcheck:
  path: /healthz
  timeout: 2s
  interval: 10s
  retries: 3

cache:
  enabled: true
  driver: redis
  ttl: 600s
  prefix: "gw:v2:"
  cluster_mode: true

security:
  cors_origins:
    - https://console.example.com
    - https://tools.example.com
  rate_limit: 300/min
  strict_transport: true`;

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function splitLines(value: string): string[] {
  if (value === '') {
    return [];
  }
  return value.split('\n');
}

function normalizeLineForCompare(line: string, options: Pick<DiffOptions, 'ignoreWhitespace' | 'ignoreCase'>): string {
  let result = line;
  if (options.ignoreWhitespace) {
    result = result.trim().replace(/\s+/g, ' ');
  }
  if (options.ignoreCase) {
    result = result.toLocaleLowerCase();
  }
  return result;
}

function tokenizeInline(line: string): string[] {
  if (line === '') {
    return [];
  }
  return line.match(/[A-Za-z0-9_]+|\s+|./gu) ?? [line];
}

function mergeSegments(segments: DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = [];
  for (const segment of segments) {
    if (segment.text === '') {
      continue;
    }
    const previous = merged.at(-1);
    if (previous?.changed === segment.changed) {
      previous.text += segment.text;
    }
    else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

function computeInlineHighlights(
  oldText: string,
  newText: string,
  ignoreCase: boolean,
): { left: DiffSegment[]; right: DiffSegment[] } | null {
  if (oldText === '' || newText === '') {
    return null;
  }
  const oldTokens = tokenizeInline(oldText);
  const newTokens = tokenizeInline(newText);
  if (oldTokens.length + newTokens.length > 600) {
    return null;
  }

  const changes = diffArrays(oldTokens, newTokens, {
    comparator: ignoreCase
      ? (left, right) => left.toLocaleLowerCase() === right.toLocaleLowerCase()
      : undefined,
  });

  const left: DiffSegment[] = [];
  const right: DiffSegment[] = [];
  let commonLength = 0;
  let oldCursor = 0;

  for (const part of changes) {
    const chunk = part.value.join('');
    if (part.removed) {
      left.push({ text: chunk, changed: true });
      oldCursor += part.value.length;
    }
    else if (part.added) {
      right.push({ text: chunk, changed: true });
    }
    else {
      const oldChunk = oldTokens.slice(oldCursor, oldCursor + part.value.length).join('');
      oldCursor += part.value.length;
      left.push({ text: oldChunk, changed: false });
      right.push({ text: chunk, changed: false });
      commonLength += chunk.trim().length;
    }
  }

  const maxLength = Math.max(oldText.trim().length, newText.trim().length);
  if (maxLength > 0 && commonLength / maxLength < 0.25) {
    return null;
  }

  return {
    left: mergeSegments(left),
    right: mergeSegments(right),
  };
}

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (line.type === 'equal') {
      rows.push({
        kind: 'equal',
        left: line,
        right: line,
        changeGroup: null,
      });
      index += 1;
      continue;
    }

    const deletes: DiffLine[] = [];
    const inserts: DiffLine[] = [];
    const group = line.changeGroup;

    while (index < lines.length && lines[index].type !== 'equal') {
      const current = lines[index];
      if (current.type === 'delete') {
        deletes.push(current);
      }
      else {
        inserts.push(current);
      }
      index += 1;
    }

    const pairCount = Math.max(deletes.length, inserts.length);
    for (let offset = 0; offset < pairCount; offset += 1) {
      rows.push({
        kind: 'change',
        left: deletes[offset] ?? null,
        right: inserts[offset] ?? null,
        changeGroup: group,
      });
    }
  }

  return rows;
}

function formatHunkHeader(slice: DiffLine[]): string {
  let oldStart: number | null = null;
  let newStart: number | null = null;
  let oldCount = 0;
  let newCount = 0;

  for (const line of slice) {
    if (line.oldLine !== null) {
      oldStart ??= line.oldLine;
      oldCount += 1;
    }
    if (line.newLine !== null) {
      newStart ??= line.newLine;
      newCount += 1;
    }
  }

  const safeOldStart = oldStart ?? 0;
  const safeNewStart = newStart ?? 0;
  return `@@ -${safeOldStart},${oldCount} +${safeNewStart},${newCount} @@`;
}

function buildDiffstat(added: number, removed: number): DiffstatSquare[] {
  const total = added + removed;
  if (total === 0) {
    return ['neutral', 'neutral', 'neutral', 'neutral', 'neutral'];
  }

  let green = 0;
  let red = 0;

  if (total <= 5) {
    green = added;
    red = removed;
  }
  else {
    green = added > 0 ? Math.max(1, Math.round((added / total) * 5)) : 0;
    red = removed > 0 ? Math.max(1, 5 - green) : 0;
    if (green + red > 5) {
      green = 5 - red;
    }
  }

  const squares: DiffstatSquare[] = [];
  for (let i = 0; i < green; i += 1) {
    squares.push('add');
  }
  for (let i = 0; i < red; i += 1) {
    squares.push('del');
  }
  while (squares.length < 5) {
    squares.push('neutral');
  }
  return squares;
}

function buildDisplayBlocks(lines: DiffLine[], contextLines: number): DisplayBlock[] {
  if (lines.length === 0) {
    return [];
  }

  const visible = new Array<boolean>(lines.length).fill(false);
  let hasChange = false;

  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].type !== 'equal') {
      hasChange = true;
      const from = Math.max(0, i - contextLines);
      const to = Math.min(lines.length - 1, i + contextLines);
      for (let j = from; j <= to; j += 1) {
        visible[j] = true;
      }
    }
  }

  if (!hasChange) {
    return [
      {
        kind: 'lines',
        id: 0,
        hunkHeader: null,
        lines,
        splitRows: buildSplitRows(lines),
      },
    ];
  }

  // Avoid tiny 1-2 line collapsed gaps that take as much space as the lines themselves.
  let cursor = 0;
  while (cursor < lines.length) {
    if (visible[cursor]) {
      cursor += 1;
      continue;
    }
    const start = cursor;
    while (cursor < lines.length && !visible[cursor]) {
      cursor += 1;
    }
    if (cursor - start <= 2) {
      for (let i = start; i < cursor; i += 1) {
        visible[i] = true;
      }
    }
  }

  const blocks: DisplayBlock[] = [];
  let blockId = 0;
  let index = 0;

  while (index < lines.length) {
    const isVisible = visible[index];
    const start = index;
    while (index < lines.length && visible[index] === isVisible) {
      index += 1;
    }

    if (isVisible) {
      const slice = lines.slice(start, index);
      blocks.push({
        kind: 'lines',
        id: blockId,
        hunkHeader: formatHunkHeader(slice),
        lines: slice,
        splitRows: buildSplitRows(slice),
      });
    }
    else {
      blocks.push({
        kind: 'gap',
        id: blockId,
        startIndex: start,
        endIndex: index,
        hiddenCount: index - start,
        hunkHeader: null,
      });
    }
    blockId += 1;
  }

  // Attach the following hunk header onto each gap for GitHub-style expandable @@ rows.
  for (let i = 0; i < blocks.length - 1; i += 1) {
    const block = blocks[i];
    const next = blocks[i + 1];
    if (block.kind === 'gap' && next.kind === 'lines') {
      block.hunkHeader = next.hunkHeader;
    }
  }

  return blocks;
}

export function computeDiff(original: string, modified: string, options: DiffOptions): DiffResult {
  const empty = original === '' && modified === '';
  const normalizedOriginal = normalizeNewlines(original);
  const normalizedModified = normalizeNewlines(modified);
  const exactIdentical = original === modified;
  const lineEndingOnly = !exactIdentical && normalizedOriginal === normalizedModified;

  if (empty) {
    return {
      empty: true,
      identical: true,
      lineEndingOnly: false,
      filteredIdentical: false,
      added: 0,
      removed: 0,
      unchanged: 0,
      changeGroups: 0,
      diffstat: buildDiffstat(0, 0),
      lines: [],
      allSplitRows: [],
      blocks: [],
      patch: '',
    };
  }

  const oldLines = splitLines(normalizedOriginal);
  const newLines = splitLines(normalizedModified);
  const useCustomCompare = options.ignoreWhitespace || options.ignoreCase;

  const changes = diffArrays(oldLines, newLines, {
    comparator: useCustomCompare
      ? (left, right) => normalizeLineForCompare(left, options) === normalizeLineForCompare(right, options)
      : undefined,
  });

  const lines: DiffLine[] = [];
  let oldNum = 1;
  let newNum = 1;
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let changeGroups = 0;
  let inChangeGroup = false;

  for (const part of changes) {
    if (part.removed) {
      if (!inChangeGroup) {
        inChangeGroup = true;
        changeGroups += 1;
      }
      for (const text of part.value) {
        lines.push({
          type: 'delete',
          oldLine: oldNum,
          newLine: null,
          text,
          changeGroup: changeGroups - 1,
        });
        oldNum += 1;
        removed += 1;
      }
    }
    else if (part.added) {
      if (!inChangeGroup) {
        inChangeGroup = true;
        changeGroups += 1;
      }
      for (const text of part.value) {
        lines.push({
          type: 'insert',
          oldLine: null,
          newLine: newNum,
          text,
          changeGroup: changeGroups - 1,
        });
        newNum += 1;
        added += 1;
      }
    }
    else {
      inChangeGroup = false;
      for (const text of part.value) {
        lines.push({
          type: 'equal',
          oldLine: oldNum,
          newLine: newNum,
          text,
          changeGroup: null,
        });
        oldNum += 1;
        newNum += 1;
        unchanged += 1;
      }
    }
  }

  // Enrich paired delete+insert runs with intraline diff segments.
  let cursor = 0;
  while (cursor < lines.length) {
    if (lines[cursor].type === 'equal') {
      cursor += 1;
      continue;
    }

    const deletes: DiffLine[] = [];
    const inserts: DiffLine[] = [];
    while (cursor < lines.length && lines[cursor].type !== 'equal') {
      const current = lines[cursor];
      if (current.type === 'delete') {
        deletes.push(current);
      }
      else {
        inserts.push(current);
      }
      cursor += 1;
    }

    const pairs = Math.min(deletes.length, inserts.length);
    for (let i = 0; i < pairs; i += 1) {
      const highlights = computeInlineHighlights(
        deletes[i].text,
        inserts[i].text,
        options.ignoreCase,
      );
      if (highlights) {
        deletes[i].segments = highlights.left;
        inserts[i].segments = highlights.right;
      }
    }
  }

  const identical = added === 0 && removed === 0;
  const filteredIdentical = identical && !exactIdentical && !lineEndingOnly;
  const allSplitRows = buildSplitRows(lines);
  const blocks = buildDisplayBlocks(lines, options.contextLines);
  const patch = identical
    ? ''
    : createTwoFilesPatch(
      'a/original',
      'b/modified',
      normalizedOriginal,
      normalizedModified,
      '',
      '',
      {
        context: options.contextLines,
        ignoreWhitespace: options.ignoreWhitespace,
      },
    );

  return {
    empty: false,
    identical,
    lineEndingOnly,
    filteredIdentical,
    added,
    removed,
    unchanged,
    changeGroups,
    diffstat: buildDiffstat(added, removed),
    lines,
    allSplitRows,
    blocks,
    patch,
  };
}
