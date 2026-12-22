import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Board } from '@/components/board/Board';
import { OPEN_ACCOUNT } from '@/components/board/bits';
import { EGG_COUNT_PATH, OPEN_EGG_COUNT } from '@/lib/eggs';
import { EggsSheet } from '@/components/board/EggsSheet';
import { Footer } from '@/components/Footer';
import { PullToRefresh } from '@/components/PullToRefresh';
import { APP_KEY } from '@/config/app';
import { CATALOG, appIds, appLook, appUrl, opensInTab } from '@/config/catalog';
import { useTheme } from '@/context/ThemeContext';
import { mergeTodos } from '@/lib/agenda';
import { useIsDesk, useIsPhone } from '@/hooks/useMedia';
import { useStored } from '@/hooks/useStored';
import { useTick } from '@/hooks/useTick';
import { accountsOn, USER_CHANGED, useHiveUser } from './account';
import { connectGoogle } from './googleConnect';
import { connectRequest } from './googleReturn';
import { useBrainBadge } from './brainBadge';
import { rememberJoinCode } from './joinCode';
import { announce, listenForBusy, listenForChrome, listenForClose, listenForUsage, startBridge } from './bridge';
import { ContextMenu } from './Menu';
import { ArrowClockwise, ArrowRight, ArrowSquareOut, House, SquareSplitHorizontal, X } from '@phosphor-icons/react';
import { forwardBatch, hiveScreen, trackHive } from './usage';
import { isBusy, markBusy } from './busy';
import { AppearanceSheet, IconEditor } from './Customize';
import { ClockScreen } from './ClockScreen';
import { Home } from './Home';
import { AppFades } from './Launch';
import { addApp, addStack, addToFolder, addWidget, createFolder, defaultLayout, deleteFolder, locate, normalize, rename, stackWith, takeOut } from './layout';
import { DEFAULT_LOOK, WALLPAPERS, accentFor, fromSaved, homeStyle } from './look';
import { HiveMap } from './HiveMap';
import { ASK_EVENT } from './shell';
import { AddSheet, AppFrame, FolderView, NewFolderSheet, StackSheet, StackWithSheet } from './Sheets';
import { Spotlight } from './Spotlight';
import { DevBadge } from './DevBadge';
import { WidgetActions } from './live';
import { WIDGETS, signals, useLiveBoard, widgetIds } from './widgets';
import { islandSoon, todayIn } from './folksModel';

/** Folks' island line from the copy Folks keeps on this device (a count only; Folks itself is private). */
const folksSoonLine = (now) => {
  try { return islandSoon(JSON.parse(localStorage.getItem('hive.folks.cache') || 'null'), todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, now)); } catch { return null; }
};
import { homeView, showView, viewIn } from './nav';
import { TABLET_QUERY } from './device';
import { useFaceSwitch } from './useFaceSwitch';
import { FacePill } from '@/components/board/Faces';
import { BesidePicker, Rail, ShortcutsSheet, SplitDivider } from './Desk';
import { paneable, railOrder, typing } from './deskModel';

const KEEP_FRAMES = 3; // recently used apps stay loaded, so switching back is instant
const IDLE_HOME_MS = 2 * 60 * 1000;
const IDLE_APP_MS = 15 * 60 * 1000;

/**
 * A device that already used Fridge Board (it has the board key) and isn't a
 * phone is the fridge tablet: it keeps opening straight to the board. Tablet,
 * not width, so the fridge's Fire counts whichever way up it starts.
 */
function firstSettings() {
  let hadBoard = false;
  try { hadBoard = !!localStorage.getItem(`${APP_KEY}.boardKey`); } catch { /* ignore */ }
  const tablet = window.matchMedia?.(TABLET_QUERY).matches;
  return { start: hadBoard && tablet ? 'board' : 'home', idle: hadBoard && tablet ? 'board' : 'off' };
}

/**
 * What a screen does when left alone: 'board' (back to Fridge Board), 'clock'
 * (the clock screen) or 'off'. Settings saved before the clock screen existed
 * had a yes/no `idleToBoard`; that still means what it meant.
 */
const idleOf = (s) => s.idle ?? (s.idleToBoard ? 'board' : 'off');

// Apps that can't be framed open in a tab, never here.
// The Brain app loads only when it's opened: most screens never open it.
// Settings is a big screen most visits never open.
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
const Brain = lazy(() => import('./Brain').then((m) => ({ default: m.Brain })));
const Insights = lazy(() => import('./Insights').then((m) => ({ default: m.Insights })));
const Finances = lazy(() => import('./Finances').then((m) => ({ default: m.Finances })));
const Jobs = lazy(() => import('./Jobs').then((m) => ({ default: m.Jobs })));
const Workshop = lazy(() => import('./Workshop').then((m) => ({ default: m.Workshop })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Notes = lazy(() => import('./Notes').then((m) => ({ default: m.Notes })));
const Folks = lazy(() => import('./Folks').then((m) => ({ default: m.Folks })));
const Land = lazy(() => import('./Land').then((m) => ({ default: m.Land })));
const Flights = lazy(() => import('./Flights').then((m) => ({ default: m.Flights })));
const Auctions = lazy(() => import('./Auctions').then((m) => ({ default: m.Auctions })));
const Tasks = lazy(() => import('./Tasks').then((m) => ({ default: m.Tasks })));

const isView = (h) => !!CATALOG[h] && CATALOG[h].frame !== false;
const viewFromHash = () => viewIn(window.location, isView);

/**
 * Hive: a home screen of every app. Fridge Board runs natively inside it; the
 * other apps open full screen in a frame. The address bar holds the open app
 * (#kitchenhub), so the phone's back gesture goes home.
 */
export function Hive() {
  const phone = useIsPhone();
  const desk = useIsDesk(); // laptop or desktop: the sidebar workspace (Desk.jsx)
  const [s, setSettings] = useStored('hive.settings', firstSettings());
  const idle = idleOf(s);
  const [resting, setResting] = useState(() => s.start === 'clock' && !viewFromHash());

  const [stored, setStored] = useStored('hive.layout', null);
  const layout = useMemo(() => normalize(stored ?? defaultLayout(), appIds, widgetIds), [stored]);
  const setLayout = useCallback((next) => setStored(typeof next === 'function' ? next(layout) : next), [layout, setStored]);

  const [view, setView] = useState(() => viewFromHash() ?? (s.start === 'board' ? 'board' : null));
  const [stackEdit, setStackEdit] = useState(null);
  const [stackOn, setStackOn] = useState(null); // "Stack with…": the widget or stack to stack onto
  const [recent, setRecent] = useState(() => (view && view !== 'board' ? [view] : []));
  const [boardOpened, setBoardOpened] = useState(view === 'board');
  const [editing, setEditing] = useState(false);
  const [folder, setFolder] = useState(null); // { key, rect }
  const folderRef = useRef(null); // the open folder, readable from callbacks
  folderRef.current = folder;
  const fromFolder = useRef(null); // the folder the open app came from: closing the app returns to it
  const [sheet, setSheet] = useState(null); // 'add' | 'settings' | 'account' | 'google' | 'look' | 'search'
  const [iconEdit, setIconEdit] = useState(null);
  const fades = useRef(null); // opening and closing apps (Launch.jsx); its own state, so a fade re-renders nothing here
  const viewRef = useRef(view);
  viewRef.current = view;
  const [paths, setPaths] = useState({}); // app id → { path, n } for shortcuts
  const [recentApps, setRecentApps] = useStored('hive.recent', []);
  // The laptop workspace: a second app beside the first, the divider, the sidebar's width.
  const [deskPrefs, setDeskPrefs] = useStored('hive.desk', { slim: false, split: 0.5 });
  const [side, setSide] = useState(null);
  const sideRef = useRef(side);
  sideRef.current = side;
  const [picker, setPicker] = useState(false);
  const [keys, setKeys] = useState(false);
  const [dragging, setDragging] = useState(false);
  // One header per app (public/hive-chrome.js): apps that draw their own Hive
  // button, so Hive's bar steps aside; their menu; reloads asked from it.
  const [owned, setOwned] = useState({});
  const [appMenu, setAppMenu] = useState(null); // { id, rect }
  const [reloads, setReloads] = useState({});
  const slim = !!deskPrefs.slim;
  const split = Math.min(0.75, Math.max(0.25, Number(deskPrefs.split) || 0.5));

  // How the home screen looks (Settings → Wallpaper & home screen).
  const [storedLook, setStoredLook] = useStored('hive.look', DEFAULT_LOOK);
  const look = { ...DEFAULT_LOOK, ...fromSaved(storedLook) };
  const setLook = useCallback((f) => setStoredLook((l) => (typeof f === 'function' ? f({ ...DEFAULT_LOOK, ...fromSaved(l) }) : f)), [setStoredLook]);
  const [photo, setPhoto] = useStored('hive.wallpaperPhoto', null);
  const { dark: themeDark } = useTheme();
  const wall = look.wallpaper === 'photo' && photo ? { css: `center / cover no-repeat url(${photo.dataUrl})`, dark: photo.dark } : WALLPAPERS[look.wallpaper] || WALLPAPERS.honey;
  const accent = accentFor(look, photo);
  const inTab = useCallback((id) => opensInTab(id, look), [look.inside, look.external]); // eslint-disable-line react-hooks/exhaustive-deps
  const wallDark = look.dim || (['honey', 'plain'].includes(look.wallpaper) || !WALLPAPERS[look.wallpaper] && look.wallpaper !== 'photo' ? themeDark : !!wall.dark);
  // The fridge tablet (opens to the board, or drifts back to it) keeps the icon home unless someone picks the map.
  const mapHome = homeStyle(look, s.start === 'board' || idle === 'board') === 'map';

  // One Hive sign-in, handed to apps in frames as short passes (bridge.js).
  const { user, ready, recovering } = useHiveUser();
  // Back from a reset-password link: go home and ask for the new password.
  useEffect(() => { if (recovering) { setView(null); setSheet('account'); } }, [recovering]);
  const signedIn = useRef(null);
  // Apps match people by email, so only a confirmed email counts as signed in.
  // null until the saved session has loaded: an app that says hello sooner
  // (Hive reopened on #learnleaf) is answered once it has, not told "signed out".
  signedIn.current = ready ? !!user?.verified : null;
  useEffect(() => startBridge(() => signedIn.current), []);
  const firstAnnounce = useRef(true);
  useEffect(() => {
    if (!ready) return;
    announce(!!user?.verified);
    if (firstAnnounce.current) { firstAnnounce.current = false; return; }
    window.dispatchEvent(new Event(USER_CHANGED)); // the board and widgets reload as the new person
  }, [user?.verified, ready]);
  const account = { on: accountsOn, ready, user, open: () => setSheet('account') };

  // `?connect=google&back=…`: another app (Our Den) sent someone to connect
  // Google. Signed in, straight to Google; otherwise sign in first.
  useEffect(() => {
    if (!ready) return;
    const asked = connectRequest(location.search, location.origin);
    if (!asked) return;
    const url = new URL(location.href);
    url.searchParams.delete('connect'); url.searchParams.delete('back');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    if (!user?.verified) { setSheet('account'); return; }
    connectGoogle({ back: asked.back }).catch(() => setSheet('account'));
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // `?open=email`: the phone notification for new drafts from email.
  useEffect(() => {
    if (!ready || new URLSearchParams(location.search).get('open') !== 'email') return;
    const url = new URL(location.href);
    url.searchParams.delete('open');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    setSheet(accountsOn && user && !user.screen ? 'email' : 'settings');
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Linked Google accounts: back from Google (`?gaccounts=…`, which the page reads and clears) or
  // the "reconnect Google" phone notification (`?open=gaccounts`).
  useEffect(() => {
    if (!ready) return;
    const q = new URLSearchParams(location.search);
    if (!q.get('gaccounts') && q.get('open') !== 'gaccounts') return;
    if (q.get('open') === 'gaccounts') {
      const url = new URL(location.href);
      url.searchParams.delete('open');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
    setSheet(accountsOn && user && !user.screen ? 'gaccounts' : 'settings');
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // `?join=CODE`: a household invite link. Keep the code for the Account
  // sheet (it survives signing in or creating an account) and open it.
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('join');
    if (!code) return;
    rememberJoinCode(code);
    const url = new URL(location.href);
    url.searchParams.delete('join');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    setSheet('account');
  }, []);

  const { data, act } = useLiveBoard();
  // Household screen: who's looking, for the board and the home screen's header (src/hive/useFaceSwitch.js).
  const [teaching, setTeaching] = useState(false);
  const faces = useFaceSwitch(data?.screen?.people || null, { hold: teaching });
  const now = new Date(useTick(30000));
  const minute = Math.floor(now.getTime() / 60000);
  const sig = useMemo(() => ({ ...signals(data, now), folksSoon: folksSoonLine(now) }), [data, minute]); // eslint-disable-line react-hooks/exhaustive-deps

  // Badges: what's waiting in each app, from the same feed as the widgets.
  const brainWaiting = useBrainBadge(accountsOn && user?.verified ? user.uid : null);
  const badges = useMemo(() => {
    if (!data) return brainWaiting ? { brain: brainWaiting } : {};
    const due = mergeTodos({ learnleaf: data.tasks, subjects: data.subjects }, now).filter((t) => t.n != null && t.n <= 0 && !data.todosDone?.includes(t.key)).length;
    const chores = data.chores.filter((c) => !c.done).length;
    return {
      board: chores,
      galaxyfarm: chores,
      kitchenhub: data.shopping.filter((i) => !i.bought).length,
      learnleaf: due,
      ...(brainWaiting ? { brain: brainWaiting } : {}),
    };
  }, [data, brainWaiting]); // eslint-disable-line react-hooks/exhaustive-deps

  // The address is the source of truth for which app is open (nav.js); the
  // back gesture changes it, and Hive follows.
  useEffect(() => {
    const on = () => setView(viewFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Each view keeps its own scroll position (the board scrolls the page on phones).
  const scrolls = useRef({});
  const lastView = useRef(view);
  useEffect(() => {
    scrolls.current[lastView.current ?? 'home'] = window.scrollY;
    lastView.current = view;
    window.scrollTo(0, scrolls.current[view ?? 'home'] ?? 0);
    if (view === 'board') setBoardOpened(true);
    else if (view) setRecent((r) => [view, ...r.filter((x) => x !== view)].slice(0, KEEP_FRAMES));
    if (view) { setEditing(false); setFolder(null); setSheet(null); }
    if (view) setRecentApps((r) => [view, ...r.filter((x) => x !== view)].slice(0, 12));
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Two apps side by side only while both are framed apps, two different ones, on a wide screen.
  useEffect(() => {
    if (side && (!desk || !view || view === side || !paneable(view, inTab))) setSide(null);
    if (!view || !desk) setPicker(false);
  }, [side, view, desk, inTab]);

  // Leaving an app, however it happens (Home, the home bar, the back gesture,
  // Escape): it fades out over the home screen. Before paint, so the home
  // screen never flashes without it.
  const shown = useRef(view);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = view;
    if (!was || view) return;
    // An app opened from a folder: closing it lands back in that folder, not on the bare home screen.
    const back = fromFolder.current;
    fromFolder.current = null;
    if (back && !sheet && locate(layout, back.key)?.item.k === 'folder') setFolder({ ...back, still: true });
    // Gone without a fade (the back gesture): the cover goes up before this paints and fades off.
    if (!fades.current?.busy()) fades.current?.reveal();
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const navigate = useCallback((id) => {
    if (showView(window, id, isView)) setView(id); // no hashchange follows
  }, []);

  /** Open an app; `path` opens it at a page, for shortcuts and search results. */
  const open = useCallback((id, from, path) => {
    const a = CATALOG[id];
    if (!a) return;
    fromFolder.current = folderRef.current;
    setFolder(null);
    if (id === 'settings') { setSheet('settings'); return; }
    // In its own tab: apps that can't be framed, and any the person chose (in a
    // frame, a browser gives the app separate storage, so its own sign-in
    // doesn't carry over unless the app supports Sign in with Hive).
    if (opensInTab(id, look)) { window.open(appUrl(id, path), '_blank', 'noopener'); return; }
    // The cover fades in first (AppFade); the app is mounted and shown only
    // under it (showApp), so its loading never competes with the fade.
    if (viewFromHash() !== id && viewRef.current !== id && fades.current) { fades.current.open(id, path); return; }
    showApp(id, path);
  }, [navigate, look.inside, look.external]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Put an app on screen: mount it (if it isn't kept loaded already) and make it the view. */
  const showApp = useCallback((id, path) => {
    if (path) setPaths((p) => ({ ...p, [id]: { path, n: (p[id]?.n || 0) + 1 } }));
    if (id === 'board') setBoardOpened(true);
    else setRecent((r) => (r.includes(id) ? r : [id, ...r].slice(0, KEEP_FRAMES)));
    navigate(id);
  }, [navigate]);

  /** Go home now, without a fade. */
  const leaveApp = useCallback(() => {
    homeView(window); // always the home screen: never history.back() (nav.js)
    setView(null);
  }, []);

  /** Go home from an app: the cover fades over it, Hive goes home under it, and it fades off. */
  const goHome = useCallback(() => {
    const id = viewRef.current;
    if (id && fades.current && !fades.current.busy()) fades.current.close(id);
    else leaveApp();
  }, [leaveApp]);

  // The Ask bar in the map and in redesigned apps (shell/AppShell.jsx), when the app doesn't answer it itself:
  // for now Hive searches for it (Ask Hive comes in a later step of the redesign).
  const [askText, setAskText] = useState('');
  useEffect(() => {
    const on = (e) => { setAskText(String(e.detail?.text || '')); if (viewRef.current && !desk) leaveApp(); setFolder(null); setSheet('search'); };
    window.addEventListener(ASK_EVENT, on);
    return () => window.removeEventListener(ASK_EVENT, on);
  }, [leaveApp, desk]);

  // "Connect Google" and the like, from a widget or the board: Hive → Account.
  useEffect(() => {
    const on = (e) => { if (viewRef.current) leaveApp(); setFolder(null); setSheet(accountsOn ? (['email', 'gaccounts'].includes(e?.detail?.page) ? e.detail.page : 'google') : 'settings'); };
    window.addEventListener(OPEN_ACCOUNT, on);
    return () => window.removeEventListener(OPEN_ACCOUNT, on);
  }, [leaveApp]);

  // Escape goes home from an app in a frame (Fridge Board keeps Escape for its own cook mode).
  useEffect(() => {
    if (!view || view === 'board') return;
    const esc = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.hive-layer')) goHome(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [view, goHome]);

  /** Put `id` beside the app that's open (or just open it, if nothing open can share). */
  const openBeside = useCallback((id) => {
    setPicker(false);
    const v = viewRef.current;
    if (!v || !paneable(v, inTab) || !paneable(id, inTab) || id === v) { open(id); return; }
    if (id === 'board') setBoardOpened(true);
    else if (!CATALOG[id]?.native) setRecent((r) => (r.includes(id) ? r : [id, ...r].slice(0, KEEP_FRAMES)));
    setSide(id);
  }, [inTab, open]);
  const swapSides = useCallback(() => {
    const v = viewRef.current;
    if (!side || !v) return;
    navigate(side);
    setSide(v);
  }, [side, navigate]);
  /** Close one side of a split: the other one fills the screen. */
  const closePane = useCallback((id) => {
    const s = sideRef.current;
    if (!s) return;
    if (id !== s) navigate(s);
    setSide(null);
  }, [navigate]);
  /** Which side of a split `id` is on, if any. */
  const paneOf = (id) => (side ? (id === side ? 'right' : id === view ? 'left' : null) : null);
  /** A Hive tool's own "Hive" button: in a split it closes that side, otherwise it goes home. */
  const toolHome = (id) => () => (paneOf(id) ? closePane(id) : goHome());
  const toSheet = useCallback((name) => { if (viewRef.current) leaveApp(); setFolder(null); setSheet(name); }, [leaveApp]);

  // Laptop keyboard shortcuts (the list: ShortcutsSheet in Desk.jsx).
  useEffect(() => {
    if (!desk) return;
    const order = railOrder(layout).numbered;
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setFolder(null); setSheet('search'); return; }
      if (e.defaultPrevented || typing(e) || e.metaKey || e.ctrlKey || document.querySelector('.hive-layer, .spot')) return;
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        const id = order[Number(e.code.slice(5)) - 1];
        if (id) { e.preventDefault(); open(id); }
        return;
      }
      if (e.altKey) return;
      if (e.key === '?') { e.preventDefault(); setKeys(true); }
      else if (e.key === '[') { e.preventDefault(); setDeskPrefs((p) => ({ ...p, slim: !p?.slim })); }
      else if (e.key === '\\') {
        e.preventDefault();
        if (side) setSide(null);
        else if (viewRef.current && paneable(viewRef.current, inTab)) setPicker(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [desk, layout, side, open, inTab, setDeskPrefs]);

  // Ticking off the egg round, on the board or a widget: the egg count, in a
  // popup over wherever the tick was (EggsSheet), logged straight to GalaxyFarm.
  // If GalaxyFarm can't be reached that way, the popup offers its own Egg
  // Quick-Entry in a frame instead; that asks to be closed once the count is
  // logged, and goes back to where the tick was: the board on the fridge, else
  // the home screen. `viewRef`, not the hash: the fridge can start on the board
  // with no hash.
  const [eggs, setEggs] = useState(false);
  const eggsFrom = useRef(null);
  useEffect(() => {
    const on = () => setEggs(true);
    window.addEventListener(OPEN_EGG_COUNT, on);
    return () => window.removeEventListener(OPEN_EGG_COUNT, on);
  }, []);
  const closeEggs = useCallback(() => setEggs(false), []);
  const eggsInFarm = useCallback(() => {
    setEggs(false);
    eggsFrom.current = viewRef.current;
    open('galaxyfarm', null, EGG_COUNT_PATH);
  }, [open]);
  useEffect(() => listenForChrome({
    onAsk: (id, has) => setOwned((o) => (!!o[id] === has ? o : { ...o, [id]: has })),
    onHome: (id) => { setAppMenu(null); if (id === sideRef.current) setSide(null); else if (id === viewRef.current) goHome(); },
    onMenu: (id, rect) => { if (id === viewRef.current || id === sideRef.current) setAppMenu({ id, rect }); },
  }), [goHome]);

  useEffect(() => listenForClose((id) => {
    if (viewRef.current !== id) return;
    const back = eggsFrom.current;
    eggsFrom.current = null;
    if (back === 'board') open('board'); else goHome();
  }), [goHome, open]);


  // On the fridge: when nobody is using the screen, drift back to the board,
  // or show the clock screen. An app that says it's in use (KitchenHub's cook
  // mode; taps in its frame never reach this page) counts as somebody there.
  const touched = useRef(Date.now());
  const busy = useRef({});
  useEffect(() => listenForBusy((id, on) => { busy.current = markBusy(busy.current, id, on); }), []);
  // Usage: Hive's own screens, and the batches its apps send through their frames.
  useEffect(() => (accountsOn ? trackHive() : undefined), []);
  useEffect(() => (accountsOn ? listenForUsage((b) => { forwardBatch(b); }) : undefined), []);
  useEffect(() => { hiveScreen(view, sheet); }, [view, sheet]);
  useEffect(() => {
    if (idle === 'off' || resting) return;
    const touch = () => (touched.current = Date.now());
    ['pointerdown', 'keydown'].forEach((e) => document.addEventListener(e, touch, true));
    const id = setInterval(() => {
      if (idle === 'board' && view === 'board') return;
      if (isBusy(busy.current, view)) { touched.current = Date.now(); return; }
      const limit = view ? IDLE_APP_MS : IDLE_HOME_MS;
      if (Date.now() - touched.current < limit) return;
      touched.current = Date.now();
      if (idle === 'board') open('board');
      else { if (view) goHome(); setEditing(false); setSheet(null); setFolder(null); setResting(true); }
    }, 15000);
    return () => { clearInterval(id); ['pointerdown', 'keydown'].forEach((e) => document.removeEventListener(e, touch, true)); };
  }, [idle, view, open, resting, goHome]);
  const stopResting = useCallback(() => setResting(false), []);
  const openWidget = useCallback((w, to) => {
    const def = WIDGETS[w];
    const url = to?.url || (!to?.path && def.url);
    setResting(false);
    if (url) window.open(url, '_blank', 'noopener');
    else open(def.app, null, to?.path || def.path);
  }, [open]);

  const folderItem = folder && locate(layout, folder.key)?.item;
  const onBoard = view === 'board';
  const spotAction = (a) => {
    if (viewRef.current) leaveApp();
    if (a === 'wallpaper') setSheet('look');
    else if (a === 'edit') { setSheet(null); setEditing(true); }
    else if (a === 'account') setSheet(accountsOn ? 'account' : 'settings');
    else setSheet('settings');
  };

  return (
    <div className={`hive${desk ? ' desk' : ''}${desk && slim ? ' slim' : ''}${side ? ' split' : ''}${dragging ? ' dragging' : ''}`} data-icons={look.iconStyle || 'color'} data-badges={look.badgeStyle || 'count'} style={{ ...(accent ? { '--accent': accent } : {}), '--split': split }}>
      {desk && (
        <Rail layout={layout} badges={badges} view={view} side={side} loaded={recent} collapsed={slim} now={now} user={user} inTab={inTab}
          onCollapse={() => setDeskPrefs((p) => ({ ...p, slim: !p?.slim }))} onHome={goHome} onOpen={open} onBeside={openBeside}
          onSearch={() => { setFolder(null); setSheet('search'); }} onSettings={() => toSheet('settings')}
          onAccount={() => toSheet(accountsOn ? 'account' : 'settings')} onShortcuts={() => setKeys(true)} />
      )}
      <FacePill faces={faces} />
      <DevBadge app={view} />
      {boardOpened && (
        <div className={`hive-view board-view${paneOf('board') ? ` pane-${paneOf('board')}` : ''}`} data-app-view="board" hidden={!onBoard && side !== 'board'}>
          {phone
            ? <><PullToRefresh><Board onHome={goHome} faces={faces} onTeaching={setTeaching} onScreenCode={() => toSheet('settings')} /></PullToRefresh><Footer /></>
            : <Board onHome={toolHome('board')} faces={faces} onTeaching={setTeaching} onScreenCode={() => toSheet('settings')} />}
        </div>
      )}

      {(view === 'brain' || side === 'brain') && (
        <div className={`hive-view brain-view${paneOf('brain') ? ` pane-${paneOf('brain')}` : ''}`} data-app-view="brain">
          <Suspense fallback={null}><Brain onHome={toolHome('brain')} signedIn={!!user} me={user?.uid} myName={user?.name} /></Suspense>
        </div>
      )}

      {(view === 'insights' || side === 'insights') && (
        <div className={`hive-view insights-view${paneOf('insights') ? ` pane-${paneOf('insights')}` : ''}`} data-app-view="insights">
          <Suspense fallback={null}><Insights onHome={toolHome('insights')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'finances' || side === 'finances') && (
        // data-private: usage tracking never names anything tapped in here (public/hive-track.js).
        <div className={`hive-view finances-view${paneOf('finances') ? ` pane-${paneOf('finances')}` : ''}`} data-app-view="finances" data-private="">
          <Suspense fallback={null}><Finances onHome={toolHome('finances')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'jobs' || side === 'jobs') && (
        // data-private: usage tracking never names anything tapped in here (public/hive-track.js).
        <div className={`hive-view jobs-view${paneOf('jobs') ? ` pane-${paneOf('jobs')}` : ''}`} data-app-view="jobs" data-private="">
          <Suspense fallback={null}><Jobs onHome={toolHome('jobs')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'workshop' || side === 'workshop') && (
        <div className={`hive-view workshop-view${paneOf('workshop') ? ` pane-${paneOf('workshop')}` : ''}`} data-app-view="workshop">
          <Suspense fallback={null}><Workshop onHome={toolHome('workshop')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'notes' || side === 'notes') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); notes are personal.
        <div className={`hive-view notes-view${paneOf('notes') ? ` pane-${paneOf('notes')}` : ''}`} data-app-view="notes" data-private="">
          <Suspense fallback={null}><Notes onHome={toolHome('notes')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'folks' || side === 'folks') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); people and gift ideas are personal.
        <div className={`hive-view folks-view${paneOf('folks') ? ` pane-${paneOf('folks')}` : ''}`} data-app-view="folks" data-private="">
          <Suspense fallback={null}><Folks onHome={toolHome('folks')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'land' || side === 'land') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); searches and places are personal.
        <div className={`hive-view land-view${paneOf('land') ? ` pane-${paneOf('land')}` : ''}`} data-app-view="land" data-private="">
          <Suspense fallback={null}><Land onHome={toolHome('land')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'flights' || side === 'flights') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); routes, events and travelers are personal.
        <div className={`hive-view flights-view${paneOf('flights') ? ` pane-${paneOf('flights')}` : ''}`} data-app-view="flights" data-private="">
          <Suspense fallback={null}><Flights onHome={toolHome('flights')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'auctions' || side === 'auctions') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); what you watch for is personal.
        <div className={`hive-view auctions-view${paneOf('auctions') ? ` pane-${paneOf('auctions')}` : ''}`} data-app-view="auctions" data-private="">
          <Suspense fallback={null}><Auctions onHome={toolHome('auctions')} signedIn={!!user} /></Suspense>
        </div>
      )}

      {(view === 'hivetasks' || side === 'hivetasks') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); task titles are personal.
        <div className={`hive-view tasks-view${paneOf('hivetasks') ? ` pane-${paneOf('hivetasks')}` : ''}`} data-app-view="hivetasks" data-private="">
          <Suspense fallback={null}><Tasks onHome={toolHome('hivetasks')} signedIn={!!user} loginEmail={user?.email || ''} /></Suspense>
        </div>
      )}

      {(view === 'calendar' || side === 'calendar') && (
        // data-private: usage tracking never names what's tapped in here (public/hive-track.js); event titles are personal.
        <div className={`hive-view calendar-view${paneOf('calendar') ? ` pane-${paneOf('calendar')}` : ''}`} data-app-view="calendar" data-private="">
          <Suspense fallback={null}><Calendar onHome={toolHome('calendar')} signedIn={!!user} loginEmail={user?.email || ''} /></Suspense>
        </div>
      )}

      {[...new Set([...recent, side].filter(Boolean))].filter((id) => !CATALOG[id]?.native).map((id) => (
        <AppFrame key={id} id={id} visible={view === id || side === id} onHome={goHome} path={paths[id]} ownBar={!!owned[id]} reload={reloads[id] || 0}
          desk={desk} custom={layout.custom} pane={paneOf(id)}
          onPath={(p) => setPaths((x) => ({ ...x, [id]: { path: p, n: (x[id]?.n || 0) + 1 } }))}
          onBeside={desk && id === view && !side && paneable(id, inTab) ? () => setPicker((o) => !o) : null}
          onClosePane={paneOf(id) ? () => closePane(id) : null}
          picker={picker && id === view ? <BesidePicker current={id} custom={layout.custom} inTab={inTab} onPick={openBeside} onClose={() => setPicker(false)} /> : null} />
      ))}
      {/* "Open beside" from one of Hive's own tools (an app has the picker in its bar). */}
      {picker && view && CATALOG[view]?.native && (
        <div className="tool-pickhost"><BesidePicker current={view} custom={layout.custom} inTab={inTab} onPick={openBeside} onClose={() => setPicker(false)} /></div>
      )}
      {side && view && (
        <div className="split-area"><SplitDivider split={split} setSplit={(v) => setDeskPrefs((p) => ({ ...p, split: v }))} onDragging={setDragging} onSwap={swapSides} /></div>
      )}

      {/* Kept laid out behind an open app (hidden, not removed), so it's ready the moment the app fades out. */}
      <div className={`hive-view home-view ${view ? 'behind' : ''}`} aria-hidden={view ? 'true' : undefined} inert={view ? '' : undefined} style={{ '--wall': wall.css }}>
        {mapHome ? (
          <HiveMap layout={layout} sig={sig} badges={look.badges ? badges : {}} now={now} greet={faces.person} active={!view}
            onOpen={open} onSearch={() => { setFolder(null); setSheet('search'); }} />
        ) : <>
        <div className={`wallpaper ${look.dim ? 'dim' : ''}`} aria-hidden="true" />
        <WidgetActions.Provider value={act}>
        <Home layout={layout} setLayout={setLayout} data={data} now={now} greet={faces.person} sig={sig} look={desk ? { ...look, dock: false } : look} badges={badges} dark={wallDark}
          onEditStack={setStackEdit} onStackWith={setStackOn} onClock={() => setResting(true)}
          editing={editing} setEditing={setEditing} onOpen={open}
          onOpenFolder={(key, el) => setFolder({ key, rect: el?.getBoundingClientRect?.() || null })}
          onAdd={() => setSheet('add')} onNewFolder={() => setSheet('folder')} onCustomize={() => setSheet('look')} onSearch={() => setSheet('search')}
          onEditIcon={setIconEdit} onAddToHome={(id) => setLayout(addApp(layout, id))}
          onSetExternal={(id, on) => setLook((l) => ({ ...l, external: { ...(l.external || {}), [id]: !!on } }))} account={account} />
        </WidgetActions.Provider>
        </>}
      </div>

      {!view && folderItem?.k === 'folder' && (
        <FolderView key={folderItem.key} folder={folderItem} origin={folder.rect} still={folder.still} custom={layout.custom} badges={look.badges ? badges : {}}
          editing={editing} onOpen={open} onClose={() => setFolder(null)}
          onRename={(n) => setLayout(rename(layout, folderItem.key, n))}
          spare={appIds.filter((id) => !folderItem.apps.includes(id) && locate(layout, id)?.item.k === 'app')}
          onAddApp={(id) => setLayout(addToFolder(layout, folderItem.key, id))}
          onDelete={() => { setLayout(deleteFolder(layout, folderItem.key)); setFolder(null); }}
          onTakeOut={(id) => { const next = takeOut(layout, id); setLayout(next); if (!locate(next, folderItem.key)) setFolder(null); }} />
      )}
      {!view && sheet === 'folder' && (
        <NewFolderSheet layout={layout} custom={layout.custom} onClose={() => setSheet(null)}
          onCreate={(apps, name) => { setLayout(createFolder(layout, apps, name)); setSheet(null); }} />
      )}
      {(!view || desk) && sheet === 'search' && (
        <Spotlight key={askText} initial={askText} data={data} now={now} custom={layout.custom} recent={recentApps.filter((id) => CATALOG[id])}
          onOpen={open} onAction={spotAction} onClose={() => { setSheet(null); setAskText(''); }} />
      )}
      {!view && sheet === 'look' && (
        <AppearanceSheet fridge={s.start === 'board' || idle === 'board'} look={look} setLook={setLook} photo={photo} setPhoto={setPhoto} onClose={() => setSheet(null)}
          onShowClock={() => { setSheet(null); setResting(true); }} />
      )}
      {!view && iconEdit && <IconEditor id={iconEdit} layout={layout} setLayout={setLayout} onClose={() => setIconEdit(null)} />}
      <AppFades ref={fades} custom={layout.custom} onShow={showApp} onHide={leaveApp} />
      {!view && sheet === 'add' && (
        <AddSheet layout={layout} onClose={() => setSheet(null)}
          data={data} now={now} custom={layout.custom}
          onAddApp={(id) => setLayout(addApp(layout, id))} onAddWidget={(w, size) => setLayout(addWidget(layout, w, size))}
          onAddStack={(ws, size) => { setLayout(addStack(layout, ws, size)); setSheet(null); }} />
      )}
      {!view && stackOn && locate(layout, stackOn) && (
        <StackWithSheet targetKey={stackOn} layout={layout} onClose={() => setStackOn(null)}
          onPick={(w) => {
            const next = stackWith(layout, stackOn, w);
            setLayout(next); setStackOn(null);
            // A widget stacked on a widget becomes a new stack: open it so the order can be set.
            const made = next.grid.find((i) => i.k === 'stack' && i.widgets[0] === w);
            if (made) setStackEdit(made.key);
          }} />
      )}
      {!view && stackEdit && locate(layout, stackEdit)?.item.k === 'stack' && (
        <StackSheet stack={locate(layout, stackEdit).item} layout={layout} setLayout={setLayout} onClose={() => setStackEdit(null)} />
      )}
      {keys && <ShortcutsSheet onClose={() => setKeys(false)} />}
      {appMenu && (view === appMenu.id || side === appMenu.id) && (() => {
        const id = appMenu.id;
        const a = CATALOG[id];
        const close = () => setAppMenu(null);
        const act = (f) => () => { close(); f(); };
        const jumps = (a.shortcuts || []).filter((j) => j.path.startsWith('/'));
        return (
          <ContextMenu rect={appMenu.rect} preview={null} align="start" title={appLook(id, layout.custom).name} onClose={close}
            actions={[
              { label: 'Hive home', icon: House, onSelect: act(goHome) },
              ...(jumps.length ? [{ divider: true }, ...jumps.map((j) => ({ label: j.label, icon: ArrowRight, onSelect: act(() => setPaths((x) => ({ ...x, [id]: { path: j.path, n: (x[id]?.n || 0) + 1 } }))) }))] : []),
              { divider: true },
              { label: 'Reload', icon: ArrowClockwise, onSelect: act(() => setReloads((r) => ({ ...r, [id]: (r[id] || 0) + 1 }))) },
              { label: 'Open in its own tab', icon: ArrowSquareOut, onSelect: act(() => window.open(appUrl(id, paths[id]?.path), '_blank', 'noopener')) },
              ...(desk && id === view && !side && paneable(id, inTab) ? [{ label: 'Open beside…', icon: SquareSplitHorizontal, onSelect: act(() => setPicker(true)) }] : []),
              ...(side ? [{ label: 'Close this side', icon: X, onSelect: act(() => closePane(id)) }] : []),
            ]} />
        );
      })()}
      {eggs && <EggsSheet onClose={closeEggs} onOpenFarm={eggsInFarm} />}
      {resting && (
        <ClockScreen data={data} now={now} sig={sig} rest={look.rest} custom={layout.custom}
          onOpenWidget={openWidget} onClose={stopResting} />
      )}
      {!view && (sheet === 'settings' || sheet === 'account' || sheet === 'google' || sheet === 'gaccounts' || sheet === 'email') && (
        <Suspense fallback={null}>
          <Settings start={sheet === 'settings' ? null : sheet} user={user} recovering={recovering} account={account} onClose={() => setSheet(null)}
          settings={{ ...s, idle }} setSettings={(f) => setSettings(f({ ...s, idle }))}
          onLook={() => setSheet('look')} onEdit={() => { setSheet(null); setEditing(true); }}
          onResetLayout={() => setStored(defaultLayout())}
          look={look} setLook={setLook} fridge={s.start === 'board' || idle === 'board'} />
        </Suspense>
      )}
    </div>
  );
}
