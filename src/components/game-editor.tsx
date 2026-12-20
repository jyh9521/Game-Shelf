"use client";

import { useState, type ReactNode } from "react";
import { MAX_GAME_DESCRIPTION, hltbKeys, hltbLabels, statuses, statusLabels } from "@/lib/domain";
import {
  fieldLabels,
  lockedFields,
  metadataFields,
  metadataOf,
  type Metadata,
  type MetadataField,
  type Preview,
  type Selection,
} from "@/lib/metadata-domain";
import { uploadImage } from "@/lib/client-api";
import { MetadataLookup, SourceLink } from "./metadata-lookup";
import { DescriptionTranslation } from "./description-translation";

type EditorProfile = {
  status: string;
  rating: number | null;
  hltbUrl: string;
  hltbMain: number | null;
  hltbExtras: number | null;
  hltbComplete: number | null;
  favorite: boolean;
  memo: string;
  overridesJson: string;
};
type EditorGame = Metadata & { rawgAttributed: boolean; profiles: EditorProfile[] };
type Draft = {
  values: Metadata;
  dirty: Set<MetadataField>;
  staged: Partial<Record<MetadataField, { preview: Preview; before?: string }>>;
};
const emptyValues = Object.fromEntries(metadataFields.map((field) => [field, ""])) as Metadata;

export function GameEditor({
  game,
  ownership,
  error,
  busy,
  translationConfigured,
  wish = false,
  onClose,
  onSave,
}: {
  game: EditorGame | null;
  wish?: boolean;
  ownership: ReactNode;
  error: string;
  busy: boolean;
  onClose: () => void;
  translationConfigured: boolean | null;
  onSave: (data: FormData, selected: Selection[], manual: MetadataField[]) => void;
}) {
  const personal = game?.profiles[0];
  const initial = game ? metadataOf(game) : emptyValues;
  const locks = lockedFields(personal?.overridesJson ?? "{}");
  const [draft, setDraft] = useState<Draft>(() => ({
    values: initial,
    dirty: new Set(),
    staged: {},
  }));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const stagedFields = metadataFields.filter((field) => draft.staged[field]);
  const change = (field: MetadataField, value: string) =>
    setDraft((d) => {
      const existing = d.staged[field];
      const staged = existing ? { ...d.staged, [field]: { preview: existing.preview } } : d.staged;
      return {
        ...d,
        values: { ...d.values, [field]: value },
        dirty: new Set([...d.dirty, field]),
        staged,
      };
    });
  const stage = (preview: Preview, fields: MetadataField[], replaceCover = false) =>
    setDraft((d) => {
      const values = { ...d.values },
        staged = { ...d.staged };
      for (const field of fields) {
        const fill =
          (replaceCover && field === "coverUrl") || (!locks.has(field) && !d.dirty.has(field));
        staged[field] = {
          preview,
          before: fill ? (d.staged[field]?.before ?? values[field]) : undefined,
        };
        if (fill) values[field] = preview.candidate.fields[field]!;
      }
      return { ...d, values, staged };
    });
  const clear = (field: MetadataField) =>
    setDraft((d) => {
      const staged = { ...d.staged };
      const previous = staged[field]?.before ?? (d.dirty.has(field) ? undefined : initial[field]);
      delete staged[field];
      return {
        ...d,
        staged,
        values: previous === undefined ? d.values : { ...d.values, [field]: previous },
      };
    });

  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={game ? "编辑游戏" : "登记游戏"}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <div>
            <span className="eyebrow">BUILD YOUR ARCHIVE</span>
            <h2>{game ? "编辑作品资料" : wish ? "加入愿望单" : "登记一款游戏"}</h2>
          </div>
          <button type="button" aria-label="关闭" disabled={busy} onClick={onClose}>
            ×
          </button>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const selected = new Map<string, Selection>();
            for (const field of stagedFields) {
              const token = draft.staged[field]!.preview.token;
              const existing = selected.get(token);
              if (existing) existing.fields.push(field);
              else selected.set(token, { token, fields: [field] });
            }
            onSave(new FormData(e.currentTarget), [...selected.values()], [...draft.dirty]);
          }}
        >
          <MetadataLookup
            title={draft.values.title}
            draft={draft.values}
            protectedFields={new Set([...locks, ...draft.dirty])}
            disabled={busy}
            onStage={stage}
          />
          {draft.staged.coverUrl?.preview.candidate.fields.coverUrl === draft.values.coverUrl && (
            <p className="muted" role="status">
              已选封面，保存游戏后生效。
            </p>
          )}
          {stagedFields.length > 0 && (
            <ul className="metadata-staged" aria-label="已暂存的候选字段">
              {stagedFields.map((field) => {
                const c = draft.staged[field]!.preview.candidate;
                return (
                  <li key={field}>
                    {fieldLabels[field]} · <SourceLink provider={c.provider} id={c.externalId} />
                    {(locks.has(field) || draft.dirty.has(field)) &&
                      (draft.values[field] === c.fields[field] ? "（保留锁定）" : "（仅候选）")}
                    <button
                      type="button"
                      aria-label={"移除暂存：" + fieldLabels[field]}
                      onClick={() => clear(field)}
                      disabled={busy}
                    >
                      移除
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {game?.rawgAttributed && (
            <p className="muted">
              资料来源记录包含 <SourceLink provider="rawg" />。
            </p>
          )}
          <div className="form-grid">
            {metadataFields
              .filter((f) => f !== "description")
              .map((field) => (
                <label key={field} className={field === "title" ? "wide" : undefined}>
                  {field === "coverUrl" ? "封面（图片链接或上传本地图片）" : fieldLabels[field]}
                  <input
                    name={field}
                    required={field === "title"}
                    maxLength={field === "coverUrl" ? 2000 : 500}
                    value={draft.values[field]}
                    onChange={(e) => change(field, e.target.value)}
                  />
                  {field === "coverUrl" && (
                    <span className="file-button small">
                      {uploading ? "上传中…" : "上传本地封面"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={busy || uploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setUploading(true);
                          setUploadError("");
                          uploadImage(file)
                            .then((url) => change("coverUrl", url))
                            .catch((err: Error) => setUploadError(err.message))
                            .finally(() => setUploading(false));
                        }}
                      />
                    </span>
                  )}
                  {field === "coverUrl" && uploadError && (
                    <small className="error">{uploadError}</small>
                  )}
                </label>
              ))}
            <label>
              游玩状态
              <select name="status" defaultValue={personal?.status ?? "UNPLAYED"}>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              个人评分（0–10，可留两位小数）
              <input
                name="rating"
                type="number"
                min="0"
                max="10"
                step="0.01"
                inputMode="decimal"
                placeholder="留空表示未评分"
                defaultValue={personal?.rating ?? ""}
              />
            </label>
            <fieldset className="wide hltb-fields">
              <legend>HowLongToBeat 参考时长（小时）</legend>
              {hltbKeys.map((k) => (
                <label key={k}>
                  {hltbLabels[k]}
                  <input
                    name={k}
                    type="number"
                    min="0"
                    step="0.1"
                    inputMode="decimal"
                    defaultValue={personal?.[k] ?? ""}
                  />
                </label>
              ))}
              <label className="hltb-url">
                HLTB 页面
                <input
                  name="hltbUrl"
                  type="url"
                  placeholder="https://howlongtobeat.com/game/…"
                  defaultValue={personal?.hltbUrl ?? ""}
                />
              </label>
            </fieldset>
            <label className="wide">
              简介
              <textarea
                name="description"
                rows={3}
                maxLength={MAX_GAME_DESCRIPTION}
                value={draft.values.description}
                onChange={(e) => change("description", e.target.value)}
              />
            </label>
            {translationConfigured !== null && (
              <DescriptionTranslation
                description={draft.values.description}
                configured={translationConfigured}
                disabled={busy}
                onApply={(text) => change("description", text)}
              />
            )}
            <label className="wide">
              个人备注
              <textarea name="memo" rows={3} maxLength={20000} defaultValue={personal?.memo} />
            </label>
            <label className="check wide">
              <input name="favorite" type="checkbox" defaultChecked={personal?.favorite} />
              加入我的收藏
            </label>
          </div>
          {!game && (
            <>
              <h3>{wish ? "想要的程度" : "我拥有的版本"}</h3>
              {ownership}
            </>
          )}
          <p className="muted">
            手动修改（包括清空）会锁定字段。保存后可在游戏详情逐字段查看来源或解除锁定。
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button className="primary" disabled={busy}>
              {busy ? "保存中…" : "保存游戏"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
