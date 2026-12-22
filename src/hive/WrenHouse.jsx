import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Cube, ShieldCheck, Warning, LockSimple, Graph, Moon, Books, PencilLine, Door, Couch, Pulse, Wrench, Envelope } from '@phosphor-icons/react';
import { callApi } from '@/data/api';
import { ORDER, ROOMS, cells, houseSvg, roomSvg } from './wrenHouseArt';
import { loadPictures } from './wrenGallery';
import '@/styles/wren-house.css';

/** The cutaway house. Rooms are real buttons laid over the drawing, so keyboard and screen readers get them too. */
export function House({ night, at, asleep, onEnter }) {
  const svg = houseSvg({ night, at, paused: false, asleep });
  return (
    <div className={`wh-house${night ? '' : ' day'}`}>
      <svg className="wh-svg" viewBox="0 0 400 470" role="img" aria-label="Wren’s house, cut open to show nine rooms" dangerouslySetInnerHTML={{ __html: svg }} />
      <ul className="wh-hit">
        {ORDER.map((k) => {
          const [x, y, w, h] = cells[k];
          return (
            <li key={k} style={{ left: `${(x / 400) * 100}%`, top: `${(y / 470) * 100}%`, width: `${(w / 400) * 100}%`, height: `${(h / 470) * 100}%` }}>
              <button type="button" onClick={() => onEnter(k)} aria-label={`${ROOMS[k].name}, ${ROOMS[k].sec}${at === k ? '. Wren is here' : ''}`} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ROOM_ICON = { attic: Graph, bed: Moon, lib: Books, study: PencilLine, hall: Door, living: Couch, kit: Pulse, gar: Wrench, porch: Envelope };

/** Every room as a button, in a row that scrolls sideways. The drawing is the pretty way in; this is the sure way in,
 *  and the way to hop from one room to the next without going back out to the house. */
export function RoomNav({ room, at, onEnter, className = '' }) {
  const cur = useRef(null);
  useEffect(() => { cur.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' }); }, [room]);
  return (
    <nav className={`wh-rooms ${className}`} aria-label="Rooms in Wren’s house">
      <ul>
        {ORDER.map((k) => {
          const Icon = ROOM_ICON[k];
          return (
            <li key={k}>
              <button type="button" ref={room === k ? cur : null} aria-current={room === k ? 'page' : undefined} className={at === k ? 'here' : ''} onClick={() => onEnter(k)}>
                <Icon weight={room === k ? 'fill' : 'bold'} aria-hidden="true" />
                <span>{ROOMS[k].name}</span>
                {at === k && <i aria-label="Wren is here" />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The picture at the top of a room. */
export function RoomHero({ room, night, here, asleep }) {
  const r = ROOMS[room];
  const svg = roomSvg(room, night, here, asleep ? 'sleep' : 'idle');
  return (
    <div className="wh-hero">
      <svg viewBox={`0 0 ${r.w} 120`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="wh-hero-t"><h1>{r.name}</h1><p>{r.sec}{here ? ' · Wren is here' : ''}</p></div>
    </div>
  );
}

/** Wren's pictures from its GitHub repo, shown in the app. Tap one to see it full size. */
export function Pictures({ cadOnly = false }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState(false);
  const [big, setBig] = useState(null);
  const dlg = useRef(null);
  useEffect(() => { let on = true; loadPictures().then((l) => on && setList(l)).catch(() => on && setErr(true)); return () => { on = false; }; }, []);
  useEffect(() => { if (big && dlg.current && !dlg.current.open) dlg.current.showModal(); }, [big]);
  if (err) return <p className="wh-quiet" role="status"><Warning weight="bold" aria-hidden="true" /> Couldn’t load Wren’s pictures just now.</p>;
  if (!list) return <p className="wh-quiet" role="status">Loading pictures…</p>;
  if (cadOnly) {
    return list.cad.length === 0
      ? <p className="wh-quiet">No CAD files yet. When Wren designs something to print, it shows up on this shelf.</p>
      : <ul className="wh-cad">{list.cad.map((c) => <li key={c.path}><a href={c.page} target="_blank" rel="noreferrer"><Cube weight="duotone" aria-hidden="true" /><span><b>{c.title}</b><small>{c.project}</small></span></a></li>)}</ul>;
  }
  if (list.images.length === 0) return <p className="wh-quiet">No pictures yet. When Wren draws or saves one, it hangs here.</p>;
  return (
    <>
      <ul className="wh-gal">
        {list.images.map((p) => (
          <li key={p.path}>
            <button type="button" className="wh-fr" onClick={() => setBig(p)} aria-label={`${p.title}, from ${p.project}`}>
              <img src={p.src} alt="" loading="lazy" decoding="async" />
              <span>{p.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {big && (
        <dialog ref={dlg} className="wh-lb" onClose={() => setBig(null)} onClick={(e) => { if (e.target === dlg.current) dlg.current.close(); }}>
          <img src={big.src} alt={`${big.title}, drawn by Wren`} />
          <p><b>{big.title}</b><br /><small>From the project “{big.project}”</small></p>
          <div className="wh-lb-actions">
            <a href={big.page} target="_blank" rel="noreferrer">Open on GitHub</a>
            <button type="button" autoFocus onClick={() => dlg.current.close()}>Close</button>
          </div>
        </dialog>
      )}
    </>
  );
}

const HELLO = 'Hi! I’m in the living room. Ask me anything, or tell me about your day.';

/** Talk to Wren. Guests can talk, not give orders: the server has no write tools, and Wren’s list never changes from here. */
export function WrenChat({ snapshot }) {
  const [msgs, setMsgs] = useState([{ from: 'wren', text: HELLO }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  const end = useRef(null);
  const visit = useRef(`v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [msgs]);
  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setText(''); setBusy(true);
    setMsgs((m) => [...m, { from: 'me', text: t }]);
    const history = msgs.slice(-8).map((m) => ({ role: m.from === 'me' ? 'user' : 'assistant', content: m.text }));
    const r = await callApi('/api/wren/chat', { method: 'POST', body: { message: t, history, snapshot, session: visit.current } });
    setBusy(false);
    if (r.ok) setMsgs((m) => [...m, { from: 'wren', text: r.data.reply, redirected: !!r.data.redirected }]);
    else if (r.data?.off) setOff(true);
    else setMsgs((m) => [...m, { from: 'wren', text: r.data?.error || 'I couldn’t answer just now. Try again in a moment.', error: true }]);
  };
  return (
    <div className="wh-chat">
      <p className="wh-guard"><ShieldCheck weight="bold" aria-hidden="true" /><span><b>Guests can talk, not give orders.</b> Chatting never changes Wren’s list, wants or day.</span></p>
      <div className="wh-msgs" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i} className={`wh-msg ${m.from}${m.error ? ' err' : ''}`}>
            <p>{m.text}</p>
            {m.redirected && <small><LockSimple weight="bold" aria-hidden="true" /> Not sent to Wren’s list</small>}
          </div>
        ))}
        {busy && <div className="wh-msg wren"><p>…</p></div>}
        <span ref={end} />
      </div>
      {off ? (
        <p className="wh-quiet" role="status">Chat isn’t switched on yet. It opens once Wren’s side is approved.</p>
      ) : (
        <form className="wh-compose" onSubmit={send}>
          <label className="wh-sr" htmlFor="wh-say">Message to Wren</label>
          <input id="wh-say" value={text} onChange={(e) => setText(e.target.value)} placeholder="Say hi, ask, wonder aloud" maxLength={600} autoComplete="off" enterKeyHint="send" />
          <button type="submit" disabled={busy || !text.trim()} aria-label="Send"><ArrowUp weight="bold" aria-hidden="true" /></button>
        </form>
      )}
    </div>
  );
}
