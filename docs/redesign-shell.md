# Redesign shell

The shared frame for every redesigned Hive app (Calendar, Tasks, Notes, Folks,
Finances, Job Search, Land, Brain, Workshop, Insights, Settings). Fridge Board
is not redesigned. Folks has moved to its own repo (elliotmai/hive-folks), which keeps a copy of this shell; change the shell here and carry it over. Mockups: project files `hive-app-redesign/world.html` and
`details.html`.

Import everything from `src/hive/shell`:

```jsx
import { AppShell, DetailSheet, Module, Row, ShellButton, useListView } from './shell';
```

## The rules it holds

- **Hive is always top left.** `AppShell` draws "‹ Hive"; pass the `onHome`
  your app already gets from Hive.jsx. Never draw another back-to-Hive button.
- **Ask is always the bar at the bottom** (not in Settings: pass `ask={false}`
  there and put search in the body).
- **The list is one tap away.** Your object (dial, deck, pinboard…) is the
  default; `list` adds a List / Picture switch to the top bar.
- **Every gesture has a button.** A swipe, drag or pinch needs a visible
  control that does the same thing.
- **Details open in the rising sheet** (`DetailSheet`), the same parts in every app.
- 44px targets, Phosphor icons, American spelling, no gold.

## AppShell

```jsx
const list = useListView('land'); // remembered per app on this device
<AppShell app="land" onHome={onHome}
  list={list}                                   // optional: List / Picture switch
  actions={<ShellButton icon={ArrowsClockwise} label="Refresh" onClick={load} />}
  ask={{ placeholder: 'Ask about land', onAsk }} // optional onAsk(text); ask={false} hides it
  fab={{ icon: Plus, label: 'Add a place', onClick: add }}>
  {list.on ? <TheList /> : <TheObject />}
</AppShell>
```

| prop | what |
| --- | --- |
| `app` | catalog id. Sets `--app` (the app's color) and `--app-tint` on the root, and the title. |
| `title` | overrides the catalog name. |
| `onHome` | the Hive button. |
| `actions` | top-right buttons; use `ShellButton` (`icon`, `label`, `onClick`, `pressed`, `disabled` + `why`). Keep it to one or two. |
| `list` | `{ on, set, objectLabel? }`, usually from `useListView(app)`. `objectLabel` names the picture side ("Dial", "Deck"; default "Picture"). |
| `ask` | `{ placeholder, onAsk, busy }` or `false`. Without `onAsk` the text goes to Hive (`ASK_EVENT`), which searches for it today; Ask Hive replaces that in a later step. |
| `fab` | `{ icon, label, onClick, disabled }`: the one main action, round, beside the Ask bar. |
| `tone` | `'paper'` (default) or `'ink'` (dark body for apps like Brain). |

The body pads itself so content never hides under the bar or the dock. The
shell fills its parent's height; the object can use `height: 100%`.

## DetailSheet

Render it only while open. Closes on X, Escape, the dimmed backdrop, or
dragging the handle down; focus is trapped inside and returns on close. On
laptops it is a centered panel.

```jsx
{open && (
  <DetailSheet app="land" title={place.name} status="$412,000 · listed 3 days ago"
    tabs={[{ key: 'fit', label: 'Fit' }, { key: 'facts', label: 'Facts' }]} tab={tab} onTab={setTab}
    actions={<><button className="hs-btn">Save</button><button className="hs-btn quiet">Hide</button></>}
    onClose={() => setOpen(false)}>
    <Module title="Against your wish list">
      <Row title="Under 45 min to work" detail="38 min" trail="Yes" />
    </Module>
  </DetailSheet>
)}
```

## Building blocks

- `Module` (`title`, `flat`): a heading and a card.
- `Row` (`lead`, `title`, `detail`, `trail`, `onClick`, `done`): a 56px list row; a button when it has `onClick`.
- Classes: `.hs-card`, `.hs-btn` (`.quiet`), `.hs-row`, `.hs-module-title`.

## Tokens

In `src/styles/tokens.css` (colors, space `--s1…--s7`, radii, motion) plus
`src/styles/shell.css` (the Rain City frame; see `hive-design.md`). Inside an
app use `var(--app)` and `var(--app-tint)`, never hard-coded colors, and
`var(--on)` for text on `var(--app)`. It is always night. `AppShell` puts the
app's painting behind it (`places.js`; the app's own `public/rain/` holds the
file).

## The Hive map (home)

`src/hive/HiveMap.jsx`, regions and lines in `mapModel.js`. Off by default
(Eli, 2026-12-20: the icon home is the default everywhere); anyone can turn it
on with "Home: Map" in Wallpaper & home screen. An island's live line comes from
`islandLine()`: add your app's case there (from `signals()` or `badges` in
Hive.jsx) when you have something real to say.
