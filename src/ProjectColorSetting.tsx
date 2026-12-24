import { useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { errorDetail, toast } from "./lib/toast";
import type { bbSidebarRpcContract } from "./contract";
import { useProjectColorOverrides } from "./ProjectColors";
import { automaticProjectColor, projectColorsById, savedColorSwatches } from "./project-colors";
import { SettingRow, secondaryButtonClass } from "./settings-ui";

export function ProjectColorSetting({ projectId, projectIds }: { projectId: string; projectIds: readonly string[] }) {
  const rpc = useRpc<typeof bbSidebarRpcContract>();
  const { overrides, reload } = useProjectColorOverrides();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const color = projectColorsById(projectIds, overrides).get(projectId) ?? automaticProjectColor(projectId);
  const swatches = savedColorSwatches(projectIds, overrides, projectId);
  const save = async (value: string | null) => {
    if (saving) return;
    setSaving(true);
    try {
      await rpc.call("setProjectColor", { projectId, color: value });
      await reload();
      setDraft(null);
      toast.success(value ? "Project color saved" : "Using automatic project color");
    } catch (error) {
      toast.error("Could not save project color", { description: errorDetail(error) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <SettingRow
      title="Color"
      description={
        swatches.length > 0
          ? "Pick a color another project uses, or choose a new one."
          : "Automatic colors stay the same after a rename."
      }
      control={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {swatches.length > 0 ? (
            <div role="group" aria-label="Colors used by other projects" className="flex flex-wrap gap-1">
              {swatches.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`Use ${swatch}`}
                  title={swatch}
                  disabled={saving}
                  onClick={() => void save(swatch)}
                  className="size-6 cursor-pointer rounded-full border border-border disabled:cursor-wait"
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          ) : null}
          <input
            type="color"
            aria-label="Project color"
            value={draft ?? color}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
            className="h-8 w-10 cursor-pointer rounded border border-border bg-background p-0.5 disabled:cursor-wait"
          />
          {draft !== null && draft !== color ? (
            <button type="button" className={secondaryButtonClass} disabled={saving} onClick={() => void save(draft)}>
              {saving ? "Saving..." : "Save color"}
            </button>
          ) : null}
          {overrides[projectId] ? (
            <button type="button" className={secondaryButtonClass} disabled={saving} onClick={() => void save(null)}>
              Reset color
            </button>
          ) : null}
        </div>
      }
    />
  );
}
