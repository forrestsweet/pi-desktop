import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { getWorkspaceName } from "@/lib/workspace";
import { LoaderCircleIcon, PlusIcon } from "lucide-react";
import type { FC } from "react";
import { useTranslation } from "react-i18next";

const NO_PROJECT_VALUE = "__pi_desktop_no_project__";

export const ProjectPicker: FC<{
  onAddProject: () => void;
  onProjectChange: (projectPath: string | null) => void;
  projectPath: string | null;
  projectPaths: readonly string[];
  switchingProjectPath: string | null | undefined;
}> = ({
  onAddProject,
  onProjectChange,
  projectPath,
  projectPaths,
  switchingProjectPath,
}) => {
  const { t } = useTranslation();
  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
      <span className="text-muted-foreground text-xs font-medium">
        {t("projectContext.current")}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Select
          disabled={switchingProjectPath !== undefined}
          onValueChange={(value) => {
            if (!value) return;
            onProjectChange(value === NO_PROJECT_VALUE ? null : value);
          }}
          value={projectPath ?? NO_PROJECT_VALUE}
        >
          <SelectTrigger
            aria-label={t("projectContext.manage")}
            className="min-w-44 max-w-72"
            size="sm"
          >
            <SelectValue>
              {projectPath
                ? getWorkspaceName(projectPath)
                : t("projectContext.none")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="start" className="min-w-72">
            <SelectItem value={NO_PROJECT_VALUE}>
              {t("projectContext.none")}
            </SelectItem>
            {projectPaths.map((path) => (
              <SelectItem className="py-1.5" key={path} value={path}>
                <div className="grid w-64 min-w-0 gap-0.5">
                  <div className="truncate font-medium">
                    {getWorkspaceName(path)}
                  </div>
                  <div
                    className="text-muted-foreground truncate text-xs font-normal"
                    title={path}
                  >
                    {path}
                  </div>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          aria-label={t("workspace.add")}
          disabled={switchingProjectPath !== undefined}
          onClick={onAddProject}
          size="sm"
          title={t("workspace.add")}
          type="button"
          variant="outline"
        >
          <PlusIcon />
          {t("workspace.add")}
        </Button>
        {switchingProjectPath !== undefined ? (
          <LoaderCircleIcon className="text-muted-foreground size-3.5 animate-spin" />
        ) : null}
      </div>
      <span aria-hidden="true" />
      <span
        className="text-muted-foreground min-w-0 truncate text-xs"
        title={projectPath ?? undefined}
      >
        {projectPath ?? t("projectContext.selectHint")}
      </span>
    </div>
  );
};
