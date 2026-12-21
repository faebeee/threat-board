import type { Posture } from "@/shared/api";
import { day, plural } from "@/shared/lib/format";
import { checkedShare, days, daysAgo, gaps, knowsPublishers, percent, shareOf, TIER_NAME, years } from "../model/posture";

export interface PostureSectionsProps {
  posture: Posture;
  /** Whose posture it is, such as "shop" or "all projects", for the names screen readers hear. */
  scope: string;
}

/**
 * The security posture of one project or of all of them (DESIGN_SPEC.md §16.17), in three columns: how long
 * findings stay open and how likely they are to be exploited, how big the supply chain is and who stands behind
 * it, and how much the checks saw.
 */
export function PostureSections({ posture, scope }: PostureSectionsProps) {
  const { exposure: e, surface: s, coverage: c } = posture;
  const scored = e.scored > 0;
  const missing = gaps(c);

  return (
    <div className="ps">
      <section className="ps-col" aria-label={`Exposure of ${scope}`}>
        <h3 className="section-label">Exposure</h3>
        <div className="ps-stat">
          <span className="ps-big" data-tone={e.chance >= 0.1 ? "hot" : undefined}>
            {scored ? percent(e.chance) : "—"}
          </span>
          <span className="meta">
            {scored ? `chance that one of ${plural(e.scored, "open finding")} is exploited in the next 30 days (EPSS)` : "No open finding has an EPSS score"}
            {e.top && ` · most likely ${e.top[0]} at ${percent(e.top[1])}`}
          </span>
        </div>
        <ul className="ps-list" aria-label="Open findings against their target">
          {e.tiers.map((t) => (
            <li key={t.tier} data-late={t.overdue > 0 || undefined}>
              <span>
                <strong>{TIER_NAME[t.tier]}</strong> <span className="meta">within {days(t.targetDays)}</span>
              </span>
              <span className="ps-value">{t.open === 0 ? "none open" : `${t.overdue} of ${t.open} past target`}</span>
              {t.open > 0 && (
                <span className="meta ps-wide">
                  oldest {t.oldestName}, open {days(daysAgo(t.oldest))}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="ps-group">
          <h4 className="ps-label">Exploited in attacks</h4>
          {e.exploited.length === 0 ? (
            <p className="hint">Nothing installed is on CISA's list of exploited vulnerabilities.</p>
          ) : (
            <ul className="ps-list" aria-label="Installed while exploited">
              {e.exploited.map((x) => (
                <li key={x.key} data-late>
                  <span className="mono">{x.name}</span>
                  <span className="ps-value">{days(daysAgo(x.since))} exposed</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ps-group">
          <h4 className="ps-label">Time to fix · 90 days</h4>
          {e.fixed.length === 0 ? (
            <p className="hint">No fix recorded yet.</p>
          ) : (
            <ul className="ps-list" aria-label="Time to fix">
              {e.fixed.map((f) => (
                <li key={f.tier}>
                  <span>{TIER_NAME[f.tier]}</span>
                  <span className="ps-value">median {days(Math.round(f.medianDays))}</span>
                  <span className="meta ps-wide">
                    {plural(f.fixed, "fix", "fixes")}, {f.onTime} on time
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {e.since > 0 && <p className="hint">Ages count from {day(e.since)}, when the app began to keep them.</p>}
      </section>

      <section className="ps-col" aria-label={`Supply chain of ${scope}`}>
        <h3 className="section-label">Supply chain</h3>
        <div className="ps-stat">
          <span className="ps-big">{s.packages.toLocaleString("en")}</span>
          <span className="meta">
            installed packages · {s.direct.toLocaleString("en")} direct, {s.indirect.toLocaleString("en")} pulled in by others, {s.dev.toLocaleString("en")} for
            development only{s.ecosystems.length > 0 && ` · ${s.ecosystems.join(", ")}`}
          </span>
        </div>
        <ul className="ps-list" aria-label="Supply chain">
          <li data-late={s.scripts > 0 || undefined}>
            <span>Run code when installed</span>
            <span className="ps-value">{plural(s.scripts, "package")}</span>
          </li>
          <li>
            <span>GitHub Actions</span>
            <span className="ps-value">{s.actions.toLocaleString("en")}</span>
          </li>
          {knowsPublishers(s) ? (
            <>
              <li>
                <span>Can publish your direct npm dependencies</span>
                <span className="ps-value">{plural(s.maintainers, "account")}</span>
                <span className="meta ps-wide">of {plural(s.npmKnown, "dependency", "dependencies")} whose publisher is known</span>
              </li>
              <li data-late={s.singleMaintainer > 0 || undefined}>
                <span>Rest on a single account</span>
                <span className="ps-value">{shareOf(s.singleMaintainer, s.npmKnown)}</span>
                <span className="meta ps-wide">{plural(s.singleMaintainer, "dependency", "dependencies")}</span>
              </li>
              <li>
                <span>Published with provenance</span>
                <span className="ps-value">{shareOf(s.provenance, s.npmKnown)}</span>
                <span className="meta ps-wide">trusted publishing or an attestation</span>
              </li>
            </>
          ) : (
            <li>
              <span className="hint ps-wide">
                {s.npmDirect > 0
                  ? "Who publishes your npm dependencies is not known yet. It is looked up with package health."
                  : "No direct npm dependency, so no publisher to check."}
              </span>
            </li>
          )}
          <li>
            <span>Behind the latest releases</span>
            <span className="ps-value">{s.dated > 0 ? years(s.libyears) : "—"}</span>
            <span className="meta ps-wide">
              {s.dated > 0
                ? `${s.behind} of ${plural(s.dated, "direct dependency", "direct dependencies")} behind, added up`
                : "Release dates of the direct dependencies are not known yet."}
            </span>
          </li>
        </ul>
        {s.lagging.length > 0 && (
          <ul className="ps-lag" aria-label="Furthest behind">
            {s.lagging.map((l) => (
              <li key={`${l.name}@${l.version}`}>
                <span className="mono clip">
                  {l.name} {l.version} → {l.latest}
                </span>
                <span className="meta">{years(l.years)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ps-col" aria-label={`Coverage of ${scope}`}>
        <h3 className="section-label">Coverage</h3>
        <div className="ps-stat">
          <span className="ps-big" data-tone={checkedShare(c) < 1 ? "warm" : undefined}>
            {percent(checkedShare(c))}
          </span>
          <span className="meta">
            of {plural(c.packages, "installed package")} checked against the vulnerability databases
            {c.oldestCheck > 0 && ` · oldest check ${day(c.oldestCheck)}`}
          </span>
        </div>
        {missing.length > 0 && (
          <ul className="ps-gaps" aria-label="Could not be read">
            {missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        <div className="ps-group">
          <h4 className="ps-label">Not looked at</h4>
          <ul className="ps-blind">
            {c.blind.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
