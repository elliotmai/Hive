import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Check, CircleNotch, Microphone, PaperPlaneRight, Paperclip, Sparkle, Trash, X } from '@phosphor-icons/react';
import '@/styles/ask.css';

/*
 * The Ask Hive panel: the conversation that opens from any app's Ask bar.
 * Self-contained on purpose (React and Phosphor only, its own ask.css), so it
 * can move to a shared kit. The host passes how to reach Ask Hive:
 *
 *   ask({ messages, images }, onStatus) → { reply, drafts: [{ id, summary }] }
 *   confirm(draftId)                    → { ok, text }
 *   facts() / forget(id)                → what Hive remembers about the person (optional)
 *
 * Claude only drafts. A draft is saved when the person taps Confirm here.
 * `framed`: fill the page (an app in another repo opens /ask in an iframe).
 */
const MAX_IMAGES = 3;
const MAX_SIDE = 1600;
const DANGER = /^(delete|remove|forget|clear)\b/i;
const SpeechRec = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/** A picked or pasted image as a smaller JPEG: { media_type, data (base64), preview (object URL) }. */
async function prepareImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Couldn’t read that image.'));
    r.readAsDataURL(blob);
  });
  return { media_type: 'image/jpeg', data, preview: URL.createObjectURL(blob) };
}

/** Plain text history for Claude: what was said, plus which drafts got saved so it doesn’t offer them again. */
const toHistory = (messages) => messages.filter((m) => m.text).map((m) => {
  const saved = (m.drafts || []).filter((d) => d.state === 'saved').map((d) => `[Saved: ${d.summary.split('\n')[0]}]`);
  return { role: m.role, content: [m.text, ...saved].join('\n') };
});

export function AskPanel({ app, title = 'Ask Hive', color, examples = [], initialText = '', ask, confirm, facts, forget, onChanged, onClose, framed = false }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [images, setImages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [mem, setMem] = useState(null); // null = closed, otherwise [{ id, fact }]
  const fileRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const recRef = useRef(null);
  const live = useRef(true);
  const started = useRef(false);

  useEffect(() => () => { live.current = false; recRef.current?.stop?.(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages, busy, status]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  async function send(text = input) {
    const said = text.trim();
    if (!said || busy) return;
    const sent = images;
    const next = [...messages, { role: 'user', text: said, previews: sent.map((i) => i.preview) }];
    setMessages(next); setInput(''); setError(''); setBusy(true); setStatus('Thinking'); setImages([]);
    try {
      const out = await ask({ messages: toHistory(next), images: sent.map(({ media_type, data }) => ({ media_type, data })) }, (s) => live.current && setStatus(s));
      if (live.current) setMessages((m) => [...m, { role: 'assistant', text: out.reply, drafts: (out.drafts || []).map((d) => ({ ...d, state: 'open' })) }]);
    } catch (e) { if (live.current) setError(e.message || 'Hive couldn’t answer that.'); }
    if (live.current) { setBusy(false); setStatus(''); }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (initialText.trim()) send(initialText);
    else inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addFiles(files) {
    setError('');
    const picked = [...files].filter((f) => f.type.startsWith('image/')).slice(0, MAX_IMAGES - images.length);
    try { const prepared = await Promise.all(picked.map(prepareImage)); setImages((p) => [...p, ...prepared].slice(0, MAX_IMAGES)); } catch (e) { setError(e.message); }
  }

  const setDraft = (i, id, patch) => setMessages((ms) => ms.map((m, n) => (n !== i ? m : { ...m, drafts: m.drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)) })));
  async function save(i, d) {
    setDraft(i, d.id, { state: 'saving', note: '' });
    try {
      const out = await confirm(d.id);
      setDraft(i, d.id, out.ok ? { state: 'saved', note: out.text } : { state: 'open', note: out.text });
      if (out.ok) onChanged?.();
    } catch (e) { setDraft(i, d.id, { state: 'open', note: e.message }); }
  }

  function dictate() {
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SpeechRec();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => setInput((v) => `${v ? `${v} ` : ''}${[...e.results].map((r) => r[0].transcript).join(' ').trim()}`);
    rec.onend = () => live.current && setListening(false);
    rec.onerror = () => live.current && setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }

  async function openMem() {
    if (mem) { setMem(null); return; }
    try { setMem((await facts()) || []); } catch { setError('Couldn’t read what Hive remembers.'); }
  }
  async function forgetOne(f) {
    try { await forget(f.id); setMem((m) => m.filter((x) => x.id !== f.id)); } catch { setError('Couldn’t forget that.'); }
  }

  const empty = messages.length === 0 && !busy;
  const layer = (
    <div className={`ask-layer${framed ? ' is-framed' : ''}`} style={color ? { '--ask': color } : undefined}>
      {!framed && <div className="ask-scrim" onClick={onClose} />}
      <div className="ask-sheet" role="dialog" aria-modal="true" aria-label={title} ref={panelRef} data-ask-app={app}>
        <header className="ask-head">
          <Sparkle size={22} weight="fill" className="ask-mark" aria-hidden="true" />
          <h2>{title}</h2>
          {facts && <button type="button" className="ask-ib" onClick={openMem} aria-pressed={!!mem} aria-label="What Hive remembers" title="What Hive remembers"><Brain size={20} weight="bold" aria-hidden="true" /></button>}
          <button type="button" className="ask-ib" onClick={onClose} aria-label="Close"><X size={20} weight="bold" aria-hidden="true" /></button>
        </header>

        <div className="ask-body">
          {mem && (
            <section className="ask-mem" aria-label="What Hive remembers">
              <p className="ask-muted">{mem.length ? 'Hive uses these when you ask. Say “remember …” to add one.' : 'Nothing yet. Say “remember that Mom is Linda” and Hive will keep it.'}</p>
              {mem.map((f) => (
                <div key={f.id} className="ask-fact"><span>{f.fact}</span>
                  <button type="button" className="ask-ib" onClick={() => forgetOne(f)} aria-label={`Forget: ${f.fact}`}><Trash size={18} weight="bold" aria-hidden="true" /></button>
                </div>
              ))}
            </section>
          )}
          {empty && !mem && (
            <div className="ask-empty">
              <p className="ask-muted">Ask in plain words, or attach a screenshot. Hive drafts any change and you confirm before anything is saved.</p>
              {examples.map((e) => (
                <button key={e} type="button" className="ask-example" onClick={() => send(e)}><Sparkle size={18} weight="bold" aria-hidden="true" /><span>{e}</span></button>
              ))}
            </div>
          )}

          {messages.map((m, i) => (
            <div key={i} className={`ask-msg ${m.role}`}>
              {m.previews?.length > 0 && <div className="ask-previews">{m.previews.map((p) => <img key={p} src={p} alt="Attached screenshot" />)}</div>}
              <div className="ask-bubble">{m.text}</div>
              {(m.drafts || []).map((d) => (
                <div key={d.id} className={`ask-draft${DANGER.test(d.summary) ? ' is-danger' : ''}`}>
                  <p className="ask-draft-tag">{DANGER.test(d.summary) ? 'Draft: removes something' : 'Draft'}</p>
                  <p className="ask-draft-text">{d.summary}</p>
                  {d.note && <p className={d.state === 'saved' ? 'ask-ok' : 'ask-warn'}>{d.note}</p>}
                  {d.state === 'saved' ? <p className="ask-ok"><Check size={16} weight="bold" aria-hidden="true" /> Saved</p>
                    : d.state === 'dismissed' ? <p className="ask-muted">Dismissed</p>
                      : (
                        <div className="ask-acts">
                          <button type="button" className="ask-btn" onClick={() => save(i, d)} disabled={d.state === 'saving'}>{d.state === 'saving' ? 'Saving…' : DANGER.test(d.summary) ? 'Yes, do it' : 'Confirm'}</button>
                          <button type="button" className="ask-btn quiet" onClick={() => setDraft(i, d.id, { state: 'dismissed', note: '' })} disabled={d.state === 'saving'}>Dismiss</button>
                        </div>
                      )}
                </div>
              ))}
            </div>
          ))}

          {busy && <p className="ask-status" role="status"><CircleNotch size={18} weight="bold" className="ask-spin" aria-hidden="true" />{status || 'Thinking'}…</p>}
          {error && <div className="ask-error" role="alert">{error}</div>}
          <div ref={endRef} />
        </div>

        <form className="ask-foot" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {images.length > 0 && (
            <div className="ask-previews">
              {images.map((im) => (
                <span key={im.preview} className="ask-thumb"><img src={im.preview} alt="Screenshot to send" />
                  <button type="button" onClick={() => setImages((p) => p.filter((x) => x !== im))} aria-label="Remove screenshot"><X size={14} weight="bold" aria-hidden="true" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="ask-row">
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <button type="button" className="ask-ib" onClick={() => fileRef.current?.click()} disabled={images.length >= MAX_IMAGES} aria-label="Attach a screenshot"><Paperclip size={20} weight="bold" aria-hidden="true" /></button>
            <input ref={inputRef} className="ask-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask or tell Hive…" enterKeyHint="send" autoComplete="off"
              onPaste={(e) => { const f = [...(e.clipboardData?.files || [])]; if (f.some((x) => x.type.startsWith('image/'))) { e.preventDefault(); addFiles(f); } }} />
            {SpeechRec && <button type="button" className="ask-ib" onClick={dictate} aria-pressed={listening} aria-label={listening ? 'Stop dictating' : 'Dictate'}><Microphone size={20} weight={listening ? 'fill' : 'bold'} aria-hidden="true" /></button>}
            <button type="submit" className="ask-go" disabled={busy || !input.trim()} aria-label="Send"><PaperPlaneRight size={18} weight="fill" aria-hidden="true" /></button>
          </div>
        </form>
      </div>
    </div>
  );
  // In its own frame (another app opens it in an iframe) it fills the frame; otherwise it rises over the app.
  return framed ? layer : createPortal(layer, document.body);
}
