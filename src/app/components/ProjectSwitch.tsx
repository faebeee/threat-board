import type { Folder, PackageRow } from "@/shared/api";
import { folderLocation } from "@/shared/lib/folders";
import { Icon, Menu } from "@/shared/ui";

export interface ProjectSwitchProps {
  folders: Folder[];
  packages: PackageRow[];
  /** The project in view, or null for all. */
  current: string | null;
  onPick: (id: string | null) => void;
  onAdd: () => void;
  onSettings: () => void;
}

/** The project menu in the title bar. Each project shows how many findings need action. */
export function ProjectSwitch({ folders, packages, current, onPick, onAdd, onSettings }: ProjectSwitchProps) {
  const folder = folders.find((f) => f.id === current);
  const actCount = (id: string) => packages.filter((p) => p.tier === "act" && p.folderId === id).length;
  return (
    <Menu className="project-switch">
      <Menu.Trigger title={folder && (folder.remote ? folderLocation(folder) : folder.path)}>
        <strong className="clip">{folder ? folder.name : "All projects"}</strong>
        {folder && <span className="path clip">{folderLocation(folder)}</span>}
        <Icon name="chevron" size={14} color="var(--muted)" />
      </Menu.Trigger>
      <Menu.List>
        {folders.length > 1 && (
          <Menu.Item current={!current} onSelect={() => onPick(null)}>
            All projects
          </Menu.Item>
        )}
        {folders.map((f) => {
          const act = actCount(f.id);
          return (
            <Menu.Item key={f.id} current={f.id === current} onSelect={() => onPick(f.id)} title={f.remote ? folderLocation(f) : f.path}>
              <span className="clip">{f.name}</span>
              {act > 0 && (
                <span className="count" aria-label={`${act} need action`}>
                  {act}
                </span>
              )}
            </Menu.Item>
          );
        })}
        <Menu.Separator />
        <Menu.Item onSelect={onAdd}>Add project…</Menu.Item>
        <Menu.Item onSelect={onSettings}>Project settings…</Menu.Item>
      </Menu.List>
    </Menu>
  );
}
