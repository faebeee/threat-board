import { applyMode, applyTheme, MODES, THEMES, ToggleGroup, useMode, useTheme, type Mode } from "@/shared/ui";

const MODE_LABEL: Record<Mode, string> = { dark: "Dark", light: "Light", system: "Match the system" };

/**
 * Settings › Appearance: dark or light mode (or the system's), and the colour theme of the window, each theme shown as
 * a small preview in its own colours and the mode in use.
 */
export function AppearanceSettings() {
  const theme = useTheme();
  const mode = useMode();
  return (
    <div className="stack tight">
      <h2>Appearance</h2>
      <p className="hint">
        The colours of the whole window, dark or light. Severity colours are the same in every theme, so a finding always looks as urgent as it is. The sun or
        moon in the title bar switches the mode too.
      </p>
      <div className="appearance-mode">
        <span aria-hidden="true">Mode</span>
        <ToggleGroup label="Mode" value={mode} onChange={applyMode}>
          {MODES.map((m) => (
            <ToggleGroup.Item key={m} value={m}>
              {MODE_LABEL[m]}
            </ToggleGroup.Item>
          ))}
        </ToggleGroup>
      </div>
      <fieldset className="themes">
        <legend className="sr">Theme</legend>
        {THEMES.map((t) => (
          <label key={t.id} className="theme-option">
            <input type="radio" name="theme" value={t.id} checked={theme === t.id} onChange={() => applyTheme(t.id)} />
            <span className="theme-preview" data-theme={t.id} aria-hidden="true">
              <span className="theme-bar" />
              <span className="theme-line" />
              <span className="theme-dots">
                <span data-severity="critical" />
                <span data-severity="high" />
                <span data-severity="moderate" />
              </span>
            </span>
            <span className="theme-name">{t.name}</span>
            <span className="meta">{t.description}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
