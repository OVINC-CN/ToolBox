import { useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import { computeDiff, SAMPLE_MODIFIED, SAMPLE_ORIGINAL } from './diff';
import type { DiffLine, DiffSegment, DisplayBlock, SplitRow } from './diff';

type ViewMode = 'split' | 'unified';

const CONTEXT_LINES = 3;

function countLines(value: string): number {
  if (value === '') {
    return 0;
  }
  return value.replace(/\r\n?/g, '\n').split('\n').length;
}

function renderSegments(line: DiffLine) {
  if (!line.segments || line.segments.length === 0) {
    return line.text === '' ? '\u00a0' : line.text;
  }

  return line.segments.map((segment: DiffSegment, index: number) => (
    segment.changed
      ? (
        <mark key={index} className={line.type === 'delete' ? 'gh-inline-del' : 'gh-inline-add'}>
          {segment.text}
        </mark>
      )
      : <span key={index}>{segment.text}</span>
  ));
}

function SplitLineCells({
  line,
  side,
}: {
  line: DiffLine | null;
  side: 'left' | 'right';
}) {
  if (!line) {
    return (
      <>
        <td className="gh-num gh-empty" aria-hidden="true" />
        <td className="gh-code gh-empty" aria-hidden="true" />
      </>
    );
  }

  const lineNumber = side === 'left' ? line.oldLine : line.newLine;
  const kindClass = line.type === 'delete'
    ? 'gh-del'
    : line.type === 'insert'
      ? 'gh-add'
      : 'gh-ctx';
  const marker = line.type === 'delete' ? '-' : line.type === 'insert' ? '+' : ' ';

  return (
    <>
      <td className={`gh-num ${kindClass}`} data-line-number={lineNumber ?? ''}>
        {lineNumber ?? ''}
      </td>
      <td className={`gh-code ${kindClass}`}>
        <div className="gh-code-inner">
          <span className="gh-marker" aria-hidden="true">{marker}</span>
          <span className="gh-text">{renderSegments(line)}</span>
        </div>
      </td>
    </>
  );
}

function ExpandIcon() {
  return (
    <svg className="gh-expand-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8.177.677l2.896 2.896a.25.25 0 0 1-.177.427H8.75v1.25a.75.75 0 0 1-1.5 0V4H5.104a.25.25 0 0 1-.177-.427L7.823.677a.25.25 0 0 1 .354 0ZM7.25 10.75a.75.75 0 0 1 1.5 0V12h2.146a.25.25 0 0 1 .177.427l-2.896 2.896a.25.25 0 0 1-.354 0l-2.896-2.896A.25.25 0 0 1 5.104 12H7.25v-1.25Zm-5-2a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 6 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 12 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"
      />
    </svg>
  );
}

export default function App() {
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');
  const [originalName, setOriginalName] = useState('原始文本');
  const [modifiedName, setModifiedName] = useState('修改后文本');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [collapseContext, setCollapseContext] = useState(true);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const [inputsOpen, setInputsOpen] = useState(true);
  const [expandedGaps, setExpandedGaps] = useState<number[]>([]);
  const [activeGroup, setActiveGroup] = useState(-1);
  const [copyStatus, setCopyStatus] = useState('');
  const [fileError, setFileError] = useState('');

  const leftFileRef = useRef<HTMLInputElement>(null);
  const rightFileRef = useRef<HTMLInputElement>(null);
  const diffBodyRef = useRef<HTMLDivElement>(null);

  const result = useMemo(
    () => computeDiff(original, modified, {
      ignoreWhitespace,
      ignoreCase,
      contextLines: CONTEXT_LINES,
    }),
    [original, modified, ignoreWhitespace, ignoreCase],
  );

  function resetViewTracking() {
    setExpandedGaps([]);
    setActiveGroup(-1);
    setCopyStatus('');
  }

  function updateOriginal(next: string) {
    setOriginal(next);
    setFileError('');
    resetViewTracking();
  }

  function updateModified(next: string) {
    setModified(next);
    setFileError('');
    resetViewTracking();
  }

  async function loadFile(side: 'left' | 'right', file: File) {
    setFileError('');
    try {
      const content = await file.text();
      if (side === 'left') {
        setOriginal(content);
        setOriginalName(file.name);
      }
      else {
        setModified(content);
        setModifiedName(file.name);
      }
      resetViewTracking();
    }
    catch {
      setFileError('无法读取所选文件，请重新选择。');
    }
  }

  function swapTexts() {
    setOriginal(modified);
    setModified(original);
    setOriginalName(modifiedName);
    setModifiedName(originalName);
    setFileError('');
    resetViewTracking();
  }

  function loadSample() {
    setOriginal(SAMPLE_ORIGINAL);
    setModified(SAMPLE_MODIFIED);
    setOriginalName('gateway.v2.3.yaml');
    setModifiedName('gateway.v2.4.yaml');
    setFileError('');
    resetViewTracking();
  }

  function clearAll() {
    setOriginal('');
    setModified('');
    setOriginalName('原始文本');
    setModifiedName('修改后文本');
    setFileError('');
    resetViewTracking();
  }

  function expandGap(gapId: number) {
    setExpandedGaps(previous => (previous.includes(gapId) ? previous : [...previous, gapId]));
  }

  function jumpToChange(delta: -1 | 1) {
    if (result.changeGroups === 0) {
      return;
    }
    const nextGroup = activeGroup < 0
      ? (delta > 0 ? 0 : result.changeGroups - 1)
      : (activeGroup + delta + result.changeGroups) % result.changeGroups;
    setActiveGroup(nextGroup);
    const target = diffBodyRef.current?.querySelector<HTMLElement>(`[data-change-group="${nextGroup}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function copyPatch() {
    if (!result.patch) {
      return;
    }
    try {
      await navigator.clipboard.writeText(result.patch);
      setCopyStatus('已复制 Patch');
    }
    catch {
      setCopyStatus('复制失败，请手动选择文本。');
    }
  }

  const visibleBlocks: DisplayBlock[] = useMemo(() => {
    if (result.empty) {
      return [];
    }
    if (!collapseContext || result.identical) {
      return [
        {
          kind: 'lines',
          id: -1,
          hunkHeader: null,
          lines: result.lines,
          splitRows: result.allSplitRows,
        },
      ];
    }
    return result.blocks;
  }, [collapseContext, result]);

  const seenGroups = new Set<number>();

  function renderSplitRows(rows: SplitRow[], blockKey: string) {
    return rows.map((row, rowIndex) => {
      const group = row.changeGroup;
      const isFirstInGroup = group !== null && !seenGroups.has(group);
      if (group !== null) {
        seenGroups.add(group);
      }
      const isFocused = group !== null && group === activeGroup;

      return (
        <tr
          key={`${blockKey}-${rowIndex}`}
          className={isFocused ? 'gh-row-active' : undefined}
          data-change-group={isFirstInGroup ? group : undefined}
        >
          <SplitLineCells line={row.left} side="left" />
          <SplitLineCells line={row.right} side="right" />
        </tr>
      );
    });
  }

  function renderUnifiedLines(lines: DiffLine[], blockKey: string) {
    return lines.map((line, lineIndex) => {
      const group = line.changeGroup;
      const isFirstInGroup = group !== null && !seenGroups.has(group);
      if (group !== null) {
        seenGroups.add(group);
      }
      const isFocused = group !== null && group === activeGroup;
      const kindClass = line.type === 'delete'
        ? 'gh-del'
        : line.type === 'insert'
          ? 'gh-add'
          : 'gh-ctx';
      const marker = line.type === 'delete' ? '-' : line.type === 'insert' ? '+' : ' ';

      return (
        <tr
          key={`${blockKey}-${lineIndex}`}
          className={isFocused ? 'gh-row-active' : undefined}
          data-change-group={isFirstInGroup ? group : undefined}
        >
          <td className={`gh-num ${kindClass}`}>{line.oldLine ?? ''}</td>
          <td className={`gh-num ${kindClass}`}>{line.newLine ?? ''}</td>
          <td className={`gh-code ${kindClass}`}>
            <div className="gh-code-inner">
              <span className="gh-marker" aria-hidden="true">{marker}</span>
              <span className="gh-text">{renderSegments(line)}</span>
            </div>
          </td>
        </tr>
      );
    });
  }

  const statusText = result.empty
    ? '粘贴或导入两段文本后自动显示差异'
    : result.lineEndingOnly
      ? '文本内容一致，仅换行符格式不同（CRLF / LF）'
      : result.filteredIdentical
        ? '在当前忽略规则下没有差异'
        : result.identical
          ? '两段文本完全一致'
          : `共 ${result.changeGroups} 处变更`;

  return (
    <main className="diff-tool">
      <section className="diff-workspace" aria-label="文本对比输入工作台">
        <div className="diff-controls">
          <div className="diff-options">
            <label className="diff-check" htmlFor="diff-collapse">
              <input
                id="diff-collapse"
                type="checkbox"
                checked={collapseContext}
                onChange={(event) => {
                  setCollapseContext(event.target.checked);
                  resetViewTracking();
                }}
              />
              折叠相同行
            </label>
            <label className="diff-check" htmlFor="diff-ignore-ws">
              <input
                id="diff-ignore-ws"
                type="checkbox"
                checked={ignoreWhitespace}
                onChange={(event) => {
                  setIgnoreWhitespace(event.target.checked);
                  resetViewTracking();
                }}
              />
              忽略空白
            </label>
            <label className="diff-check" htmlFor="diff-ignore-case">
              <input
                id="diff-ignore-case"
                type="checkbox"
                checked={ignoreCase}
                onChange={(event) => {
                  setIgnoreCase(event.target.checked);
                  resetViewTracking();
                }}
              />
              忽略大小写
            </label>
            <label className="diff-check" htmlFor="diff-wrap">
              <input
                id="diff-wrap"
                type="checkbox"
                checked={wrapLines}
                onChange={(event) => {
                  setWrapLines(event.target.checked);
                }}
              />
              自动换行
            </label>
          </div>
          <div className="diff-actions">
            <button
              type="button"
              className="diff-btn"
              onClick={swapTexts}
              disabled={original === '' && modified === ''}
            >
              交换左右
            </button>
            <button
              type="button"
              className="diff-btn"
              aria-expanded={inputsOpen}
              onClick={() => {
                setInputsOpen(open => !open);
              }}
            >
              {inputsOpen ? '收起输入' : '展开输入'}
            </button>
            <button type="button" className="diff-btn" onClick={loadSample}>
              载入示例
            </button>
            <button
              type="button"
              className="diff-btn"
              onClick={clearAll}
              disabled={original === '' && modified === ''}
            >
              清空
            </button>
          </div>
        </div>

        {fileError && (
          <p className="diff-error" role="alert">{fileError}</p>
        )}

        {inputsOpen && (
          <div className="diff-inputs">
            <div className="diff-input-card">
              <div className="diff-input-header">
                <div className="diff-input-meta">
                  <span className="diff-side-tag diff-side-old">原</span>
                  <label htmlFor="diff-original">{originalName}</label>
                  <span className="diff-count">
                    {`${countLines(original)} 行 · ${original.length} 字符`}
                  </span>
                </div>
                <div className="diff-input-tools">
                  <input
                    ref={leftFileRef}
                    type="file"
                    hidden
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) {
                        void loadFile('left', file);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="diff-link-btn"
                    onClick={() => {
                      leftFileRef.current?.click();
                    }}
                  >
                    导入文件
                  </button>
                  <button
                    type="button"
                    className="diff-link-btn"
                    disabled={original === ''}
                    onClick={() => {
                      setOriginalName('原始文本');
                      updateOriginal('');
                    }}
                  >
                    清空
                  </button>
                </div>
              </div>
              <textarea
                id="diff-original"
                value={original}
                placeholder="在此粘贴或输入原始文本…"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                onChange={(event) => {
                  updateOriginal(event.target.value);
                }}
              />
            </div>

            <div className="diff-input-card">
              <div className="diff-input-header">
                <div className="diff-input-meta">
                  <span className="diff-side-tag diff-side-new">新</span>
                  <label htmlFor="diff-modified">{modifiedName}</label>
                  <span className="diff-count">
                    {`${countLines(modified)} 行 · ${modified.length} 字符`}
                  </span>
                </div>
                <div className="diff-input-tools">
                  <input
                    ref={rightFileRef}
                    type="file"
                    hidden
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) {
                        void loadFile('right', file);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="diff-link-btn"
                    onClick={() => {
                      rightFileRef.current?.click();
                    }}
                  >
                    导入文件
                  </button>
                  <button
                    type="button"
                    className="diff-link-btn"
                    disabled={modified === ''}
                    onClick={() => {
                      setModifiedName('修改后文本');
                      updateModified('');
                    }}
                  >
                    清空
                  </button>
                </div>
              </div>
              <textarea
                id="diff-modified"
                value={modified}
                placeholder="在此粘贴或输入修改后文本…"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                onChange={(event) => {
                  updateModified(event.target.value);
                }}
              />
            </div>
          </div>
        )}
      </section>

      <section className="gh-diff" aria-label="差异对比结果">
        <header className="gh-diff-header">
          <div className="gh-diff-summary">
            <div className="gh-diffstat" aria-label={`新增 ${result.added} 行，删除 ${result.removed} 行`}>
              <span className="gh-stat-add">{`+${result.added}`}</span>
              <span className="gh-stat-del">{`−${result.removed}`}</span>
              <span className="gh-stat-squares" aria-hidden="true">
                {result.diffstat.map((square, index) => (
                  <i key={index} className={`gh-sq gh-sq-${square}`} />
                ))}
              </span>
            </div>
            <span className="gh-diff-status" role="status">{statusText}</span>
          </div>

          <div className="gh-diff-controls">
            <div className="gh-segmented" role="group" aria-label="对比视图模式">
              <button
                type="button"
                aria-pressed={viewMode === 'split'}
                onClick={() => {
                  setViewMode('split');
                }}
              >
                分栏
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'unified'}
                onClick={() => {
                  setViewMode('unified');
                }}
              >
                统一
              </button>
            </div>

            <div className="gh-nav-group" role="group" aria-label="变更块导航">
              <button
                type="button"
                className="gh-ctrl-btn"
                disabled={result.changeGroups === 0}
                onClick={() => {
                  jumpToChange(-1);
                }}
              >
                上一处
              </button>
              <button
                type="button"
                className="gh-ctrl-btn"
                disabled={result.changeGroups === 0}
                onClick={() => {
                  jumpToChange(1);
                }}
              >
                下一处
              </button>
              {result.changeGroups > 0 && (
                <span className="gh-nav-index">
                  {activeGroup >= 0 ? `${activeGroup + 1}/${result.changeGroups}` : `0/${result.changeGroups}`}
                </span>
              )}
            </div>

            <button
              type="button"
              className="gh-ctrl-btn gh-copy-btn"
              disabled={!result.patch}
              onClick={() => {
                void copyPatch();
              }}
            >
              <Icon name="copy" size={14} />
              复制 Patch
            </button>
            {copyStatus && <span className="gh-copy-status" role="status">{copyStatus}</span>}
          </div>
        </header>

        <div
          ref={diffBodyRef}
          className={`gh-diff-body${wrapLines ? ' gh-wrap' : ''}`}
        >
          {result.empty
            ? (
              <div className="gh-empty-state">
                <p>在上方输入或导入两段文本即可查看 GitHub 风格差异对比，也可以点击「载入示例」快速预览。</p>
              </div>
            )
            : (
              <table className={`gh-table gh-table-${viewMode}`}>
                {viewMode === 'split'
                  ? (
                    <colgroup>
                      <col className="gh-col-num" />
                      <col className="gh-col-code" />
                      <col className="gh-col-num" />
                      <col className="gh-col-code" />
                    </colgroup>
                  )
                  : (
                    <colgroup>
                      <col className="gh-col-num" />
                      <col className="gh-col-num" />
                      <col className="gh-col-code-unified" />
                    </colgroup>
                  )}
                <tbody>
                  {visibleBlocks.map((block, blockIndex) => {
                    if (block.kind === 'gap') {
                      const expanded = expandedGaps.includes(block.id);
                      if (expanded) {
                        const expandedLines = result.lines.slice(block.startIndex, block.endIndex);
                        if (viewMode === 'split') {
                          const expandedRows: SplitRow[] = expandedLines.map(line => ({
                            kind: 'equal',
                            left: line,
                            right: line,
                            changeGroup: null,
                          }));
                          return renderSplitRows(expandedRows, `gap-${block.id}`);
                        }
                        return renderUnifiedLines(expandedLines, `gap-${block.id}`);
                      }

                      return (
                        <tr key={`gap-${block.id}`} className="gh-hunk-row">
                          {viewMode === 'split'
                            ? (
                              <>
                                <td className="gh-hunk-num">
                                  <button
                                    type="button"
                                    className="gh-expand-btn"
                                    aria-label={`展开 ${block.hiddenCount} 行相同内容`}
                                    title={`展开 ${block.hiddenCount} 行相同内容`}
                                    onClick={() => {
                                      expandGap(block.id);
                                    }}
                                  >
                                    <ExpandIcon />
                                  </button>
                                </td>
                                <td colSpan={3} className="gh-hunk-cell">
                                  <button
                                    type="button"
                                    className="gh-hunk-expand-text"
                                    onClick={() => {
                                      expandGap(block.id);
                                    }}
                                  >
                                    {block.hunkHeader
                                      ? `${block.hunkHeader}  ·  展开 ${block.hiddenCount} 行未变更内容`
                                      : `展开其余 ${block.hiddenCount} 行未变更内容`}
                                  </button>
                                </td>
                              </>
                            )
                            : (
                              <>
                                <td colSpan={2} className="gh-hunk-num">
                                  <button
                                    type="button"
                                    className="gh-expand-btn"
                                    aria-label={`展开 ${block.hiddenCount} 行相同内容`}
                                    title={`展开 ${block.hiddenCount} 行相同内容`}
                                    onClick={() => {
                                      expandGap(block.id);
                                    }}
                                  >
                                    <ExpandIcon />
                                  </button>
                                </td>
                                <td className="gh-hunk-cell">
                                  <button
                                    type="button"
                                    className="gh-hunk-expand-text"
                                    onClick={() => {
                                      expandGap(block.id);
                                    }}
                                  >
                                    {block.hunkHeader
                                      ? `${block.hunkHeader}  ·  展开 ${block.hiddenCount} 行未变更内容`
                                      : `展开其余 ${block.hiddenCount} 行未变更内容`}
                                  </button>
                                </td>
                              </>
                            )}
                        </tr>
                      );
                    }

                    const showLeadingHunkHeader = blockIndex === 0
                      && collapseContext
                      && !result.identical
                      && block.hunkHeader !== null;

                    return [
                      showLeadingHunkHeader && (
                        <tr key={`head-${block.id}`} className="gh-hunk-row gh-hunk-static">
                          {viewMode === 'split'
                            ? (
                              <>
                                <td className="gh-hunk-num" aria-hidden="true">…</td>
                                <td colSpan={3} className="gh-hunk-cell">{block.hunkHeader}</td>
                              </>
                            )
                            : (
                              <>
                                <td colSpan={2} className="gh-hunk-num" aria-hidden="true">…</td>
                                <td className="gh-hunk-cell">{block.hunkHeader}</td>
                              </>
                            )}
                        </tr>
                      ),
                      ...(viewMode === 'split'
                        ? renderSplitRows(block.splitRows, `blk-${block.id}`)
                        : renderUnifiedLines(block.lines, `blk-${block.id}`)),
                    ];
                  })}
                </tbody>
              </table>
            )}
        </div>
      </section>
    </main>
  );
}

export { default as styles } from './styles.css?inline';
