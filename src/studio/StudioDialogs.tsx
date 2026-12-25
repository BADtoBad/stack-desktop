import { tr } from './i18n';
import { useEffect, useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFilterStore } from '../stores/filterStore';
import { loadLabels } from '../utils/labels';
import { useLabelStore } from '../stores/labelStore';
import { useSelectionStore } from '../stores/selectionStore';
import {
  go,
  notice,
  refresh,
  show,
  studio,
  useCollections,
  useStudio,
  ancestry,
  type Dialog,
} from './api';

import { IconPicker } from './SoundIcon';

const palette = ['#FA785A', '#F6B65B', '#57CDB8', '#74A9FA', '#A592F8', '#EB83B2'];
type History = {
  command: string;
  available: boolean;
  history: { id: string; source: string; created: number; count: number }[];
};

export function StudioController() {
  const { dialog, message } = useStudio();
  const client = useQueryClient();
  const last = useRef<number>();
  const { data: revision } = useQuery({
    queryKey: ['studio-revision'],
    queryFn: () => studio<number>('revision'),
    refetchInterval: 1600,
  });
  const { data: labels } = useQuery({
    queryKey: ['studio', 'labels'],
    queryFn: () => studio<string[]>('list_labels'),
  });
  useEffect(() => {
    if (revision === undefined) return;
    if (last.current !== undefined && revision !== last.current) refresh(client);
    last.current = revision;
  }, [client, revision]);
  useEffect(() => {
    if (!labels) return;
    const custom = loadLabels();
    const names = new Set(custom.map((l) => l.name));
    const extra = labels
      .filter((name) => !names.has(name))
      .map((name, i) => ({ name, color: palette[(i + 2) % palette.length] }));
    useLabelStore.setState({ labels: [...custom, ...extra] });
  }, [labels]);
  return (
    <>
      {dialog && <StudioDialog key={dialog.mode} dialog={dialog} />}
      {message && (
        <div role="status" className="st-toast">
          {message}
        </div>
      )}
    </>
  );
}

function StudioDialog({ dialog: d }: { dialog: Dialog }) {
  const client = useQueryClient();
  const { data } = useCollections();
  const lists = data?.collections ?? [];
  const current = useFilterStore((s) => s.filters.collectionId);
  const row = d.mode === 'manage' ? d.row : undefined;
  const [name, setName] = useState(row?.name ?? '');
  const [parent, setParent] = useState(
    row?.parentId ?? (d.mode === 'manage' ? d.parent : undefined) ?? ''
  );
  const [icon, setIcon] = useState(row?.icon ?? null);
  const [color, setColor] = useState(row?.color ?? palette[0]);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tags, setTags] = useState('');
  const [audio, setAudio] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toml, setToml] = useState(true);
  const config = useRef<HTMLTextAreaElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const { data: history, error: loadError } = useQuery({
    queryKey: ['studio', 'history'],
    queryFn: () => studio<History>('history'),
    enabled: d.mode === 'mcp',
  });
  const { data: metadata } = useQuery({
    queryKey: ['studio', 'asset', d.mode === 'organize' ? d.ids[0] : null],
    queryFn: () =>
      studio<{ tags: string[]; collectionIds: string[] }>('get_asset_metadata', {
        assetId: d.mode === 'organize' ? d.ids[0] : null,
      }),
    enabled: d.mode === 'organize' && d.ids.length === 1,
  });
  const title =
    d.mode === 'mcp'
      ? tr("MCP 与操作记录")
      : d.mode === 'organize'
        ? d.ids.length === 1 ? tr('Organize {0} sound', 1) : tr("整理 ") + d.ids.length + tr(" 条音效")
        : row
          ? tr("编辑归类单")
          : d.parent
            ? tr("新建子归类单")
            : tr("新建归类单");
  const parsed = tags
    .split(/[,，、\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const args = audio ? ['--allow-audio'] : [];
  const command = history?.command;
  const snippet = !command
    ? ''
    : toml
      ? '[mcp_servers.stack-studio]\ncommand = ' +
        JSON.stringify(command) +
        '\nargs = ' +
        JSON.stringify(args)
      : JSON.stringify({ mcpServers: { 'stack-studio': { command, args } } }, null, 2);
  const options = lists
    .map((item) => ({ item, path: ancestry(lists, item.id) }))
    .filter((o) => !row || !o.path.includes(row))
    .sort((a, b) =>
      a.path
        .map((c) => c.name)
        .join('/')
        .localeCompare(b.path.map((c) => c.name).join('/'), document.documentElement.lang)
    );
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>('input[type=text]')?.focus();
    return () => el.close();
  }, []);
  async function perform(task: () => Promise<void>) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await task();
      refresh(client);
    } catch (e) {
      setError(tr(e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e)));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (d.mode === 'manage') {
      const result = await studio<{ id: string; created: boolean }>(
        row ? 'edit_collection' : 'create_collection',
        { id: row?.id, name: name.trim(), color, icon, parentId: parent || null }
      );
      if (!row && !result.created) throw new Error(tr("同一级已有这个名称的归类单。"));
      go(null, result.id);
      show(null);
      notice(row ? tr("已更新归类单") : tr("已创建归类单"));
    } else if (d.mode === 'organize') {
      const result = await studio<{ changed: number }>('organize_assets', {
        collectionId: parent || null,
        assetIds: d.ids,
        tags: parsed.length ? parsed : undefined,
      });
      show(null);
      useSelectionStore.getState().clearSelection();
      notice(
        result.changed
          ? result.changed === 1 ? tr('Organized {0} sound. Undo in history.', 1) : tr("已整理 ") + result.changed + tr(" 条音效，可从操作记录撤销")
          : tr("这些音效已经归类或标注过了")
      );
    }
  }
  const close = () => {
    if (!busy) show(null);
  };
  return (
    <dialog
      ref={modal}
      className="st-modal"
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.target === modal.current) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          perform(submit);
        }}
      >
        <header>
          <h2>{title}</h2>
          <button type="button" className="st-icon" onClick={close} aria-label={tr("关闭")}>
            ×
          </button>
        </header>
        {d.mode === 'mcp' ? (
          <>
            <p>
              {tr("在本机通过标准输入输出连接。客户端可查找音效、创建归类单、添加标签和撤销批次，原音频不会被改写。")}
            </p>
            <div className="st-line">
              <div className="st-tabs">
                <button type="button" data-active={toml} onClick={() => setToml(true)}>
                  Codex
                </button>
                <button type="button" data-active={!toml} onClick={() => setToml(false)}>
                  JSON
                </button>
              </div>
              <label className="st-scope">
                <input
                  type="checkbox"
                  checked={audio}
                  onChange={(e) => setAudio(e.target.checked)}
                />
                {tr("允许读取前 3 秒音频")}
              </label>
            </div>
            <textarea
              readOnly
              spellCheck={false}
              ref={config}
              value={snippet}
              rows={toml ? 6 : 9}
              onFocus={(e) => e.target.select()}
            />
            {audio && <p>{tr("客户端调用试听工具时会收到 WAV 片段，可能转发给模型。")}</p>}
            {history && !history.available && (
              <p className="st-danger">{tr("没有找到随包的 MCP 程序。")}</p>
            )}
            <button
              type="button"
              className="st-btn primary"
              disabled={!history?.available}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(snippet);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2200);
                } catch {
                  config.current?.select();
                  if (!document.execCommand('copy')) setError(tr("已选中配置，请按 ⌘C 复制。"));
                  else setCopied(true);
                  window.setTimeout(() => setCopied(false), 2200);
                }
              }}
            >
              {copied ? tr("已复制") : tr("复制连接配置")}
            </button>
            <h3>{tr("最近的标签与归类操作")}</h3>
            {history && !history.history.length && <p>{tr("尚无可撤销的批量操作。")}</p>}
            <div className="st-history">
              {history?.history.map((entry) => (
                <div className="st-line" key={entry.id}>
                  <strong>{entry.source === 'mcp' ? 'MCP' : tr("桌面")}</strong>
                  <span>{new Date(entry.created).toLocaleString(document.documentElement.lang, { hour12: false })}</span>
                  <span>{entry.count} {tr(entry.count === 1 ? 'sound' : 'sounds')}</span>
                  <button
                    type="button"
                    className="st-btn"
                    disabled={busy}
                    onClick={() =>
                      perform(async () => {
                        await studio('undo_batch', { batchId: entry.id });
                        notice(tr("已撤销该批次"));
                      })
                    }
                  >
                    {tr("撤销")}
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            {d.mode === 'manage' && (
              <label>
                {tr("名称")}
                <input
                  type="text"
                  value={name}
                  maxLength={80}
                  required
                  placeholder={tr("例如，雨夜街道")}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label>
              {d.mode === 'manage' ? tr("上级归类单") : tr("加入归类单")}
              <select value={parent} onChange={(e) => setParent(e.target.value)}>
                <option value="">{d.mode === 'manage' ? tr("顶层") : tr("仅添加标签")}</option>
                {options.map((o) => (
                  <option key={o.item.id} value={o.item.id}>
                    {o.path.map((c) => c.name).join('  /  ')}
                    {metadata?.collectionIds.includes(o.item.id) ? '  ✓' : ''}
                  </option>
                ))}
              </select>
            </label>
            {d.mode === 'manage' ? (
              <>
              <IconPicker name={name} icon={icon} color={color} onChange={setIcon} />
              <div className="st-line st-colors">
                {palette.map((c) => (
                  <button
                    type="button"
                    aria-label={tr("颜色 ") + c}
                    style={{ background: c }}
                    key={c}
                    data-active={color === c}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
              </>
            ) : (
              <>
                <label>
                  {tr("添加标签")}
                  <input
                    type="text"
                    placeholder={tr("用逗号分隔，例如 金属、短促、室内")}
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                  />
                </label>
                {metadata?.tags?.length ? (
                  <p>{tr("已有标签")}　{metadata.tags.filter((t) => !t.startsWith('__')).join(' · ')}</p>
                ) : null}
                <p>{tr("保留已有标签和归类。音效可以加入多个归类单，文件位置保持不变。")}</p>
                {current && (
                  <button
                    type="button"
                    className="st-danger text-left"
                    onClick={() =>
                      perform(async () => {
                        const result = await studio<{ changed: number }>('remove_members', {
                          assetIds: d.ids,
                          collectionId: current,
                        });
                        if (!result.changed)
                          throw new Error(tr("选中的音效属于子归类单，请进入对应的子归类单移除。"));
                        show(null);
                        useSelectionStore.getState().clearSelection();
                        notice(result.changed === 1 ? tr('Removed one sound from this level') : tr("已从本层移除 ") + result.changed + tr(" 条音效"));
                      })
                    }
                  >
                    {tr("从当前归类单移除（仅本层）")}
                  </button>
                )}
              </>
            )}
            {remove && (
              <p className="st-danger">
                {tr("删除此归类单会移除其中的归类关系。原文件、标签和其他归类单保持不变。")}
              </p>
            )}
            <footer>
              {row && (
                <button
                  type="button"
                  className="st-danger"
                  onClick={() => {
                    if (!remove) {
                      setRemove(true);
                      return;
                    }
                    perform(async () => {
                      await studio('delete_collection', { id: row.id });
                      if (row.id === current) go(null, row.parentId);
                      show(null);
                      notice(tr("已删除归类单"));
                    });
                  }}
                >
                  {remove ? tr("确认删除") : tr("删除归类单")}
                </button>
              )}
              <button type="button" className="st-btn" onClick={close}>
                {tr("取消")}
              </button>
              <button
                className="st-btn primary"
                disabled={busy || (d.mode === 'manage' ? !name.trim() : !parent && !parsed.length)}
              >
                {d.mode === 'organize' ? tr("应用") : row ? tr("保存") : tr("创建")}
              </button>
            </footer>
          </>
        )}
        {(error || loadError) && (
          <p role="alert" className="st-danger">
            {error || String(loadError)}
          </p>
        )}
      </form>
    </dialog>
  );
}
