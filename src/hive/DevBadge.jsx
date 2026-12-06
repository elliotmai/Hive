import { useEffect, useState } from 'react';
import { Flask, X } from '@phosphor-icons/react';
import { CATALOG, appLook } from '@/config/catalog';
import { CHANNEL, isPreview } from '@/config/channel';
import { HIVE_ORIGIN } from '@/config/hive';

/*
 * The dev (and sandbox) Hive says so, quietly: a small tab hanging from the top edge,
 * and, with an app open, which version of that app it is showing. Tap it for what
 * that means. Renders nothing on the real Hive. See docs/dev-hive.md.
 */
const NAME = { dev: 'Dev', sandbox: 'Sandbox' };

/** What an app runs on this Hive: its branch ('dev', 'sandbox') or 'prod' (no branch deploy). */
const versionOf = (id) => CATALOG[id]?.version || 'prod';

export function DevBadge({ app }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (isPreview) document.title = `Hive (${CHANNEL})`; }, []);
  if (!isPreview) return null;
  const a = app && CATALOG[app] && !CATALOG[app].native ? app : null;
  const v = a ? versionOf(a) : CHANNEL;
  return (
    <>
      <button type="button" className={`dev-tab ${CHANNEL}${a && v === 'prod' ? ' is-prod' : ''}`} onClick={() => setOpen(true)}
        aria-label={`${NAME[CHANNEL]} Hive. ${a ? `${appLook(a).name} is the ${v === 'prod' ? 'production' : v} version. ` : ''}Tap for details.`}>
        <Flask weight="fill" aria-hidden="true" />
        <span>{NAME[CHANNEL]}</span>
        {a && <span className="dev-app">{v === 'prod' ? 'app: prod' : `app: ${v}`}</span>}
      </button>
      {open && <DevSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function DevSheet({ onClose }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  const apps = Object.entries(CATALOG).filter(([, c]) => c.url && !c.native);
  return (
    <div className="hive-layer scrim dev-scrim" onClick={onClose}>
      <div className="sheet-panel dev-panel" role="dialog" aria-modal="true" aria-labelledby="dev-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="dev-title">{NAME[CHANNEL]} Hive</h2>
          <button className="frame-btn" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
        </div>
        <p className="dev-lead">This is Hive’s <b>{CHANNEL}</b> branch, and each app below opens its <b>{CHANNEL}</b> branch too, so you can try work that isn’t released yet.</p>
        <p className="dev-warn"><b>The data is real.</b> {NAME[CHANNEL]} apps use the same accounts and databases as the real ones. What you add, change, delete or send here is saved for real, phone notifications included. Usage tracking is off here.</p>
        <ul className="dev-list">
          {apps.map(([id, c]) => (
            <li key={id}>
              <span>{appLook(id).name}</span>
              <span className={`dev-ver ${c.version === 'prod' ? 'prod' : 'branch'}`}>{c.version === 'prod' ? 'prod (no branch version)' : c.version}</span>
            </li>
          ))}
        </ul>
        <p className="sheet-note">Apps may ask you to sign in once each in here: the shared sign-in only works on the real address. Use the same email and password.</p>
        <a className="dev-real" href={HIVE_ORIGIN}>Go to the real Hive</a>
      </div>
    </div>
  );
}
