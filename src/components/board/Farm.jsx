import { SLOTS } from '@/lib/derive';
import { CheckRow, Fold, Freshness, OpenIn, Unavailable } from './bits';
import { DoneCircle } from './Icons';

const byText = (k, by) => (k === 'owed' ? '' : by === 24 ? 'by bedtime' : `by ${by > 12 ? by - 12 : by} ${by >= 12 ? 'pm' : 'am'}`);

export function Farm({ chores, done, onToggle, now, folds, onFold, phone, sitter, status, todos = [], todoDone = [], onToggleTodo }) {
  const hour = now.getHours() + now.getMinutes() / 60;
  // Chores from GalaxyFarm and whatever is due or late in Hive Tasks, Google Tasks and LearnLeaf: one list.
  const openTodos = todos.filter((t) => !todoDone.includes(t.key));
  const doneTodos = todos.filter((t) => todoDone.includes(t.key));
  const total = chores.length + todos.length;
  const doneItems = chores.filter((c) => done.includes(c.id));
  const doneCount = doneItems.length + doneTodos.length;
  let nowSlot = null;
  for (const [k, [, by]] of Object.entries(SLOTS)) {
    if (k !== 'owed' && hour < by && chores.some((c) => c.slot === k && !done.includes(c.id))) { nowSlot = k; break; }
  }
  const off = status?.status === 'error' || status?.status === 'off';
  return (
    <section className="zone farm" aria-label="Farm chores">
      <div className="zh">
        <h2>Chores</h2>
        <Freshness s={status} />
        <span className="count"><b>{doneCount}</b> of {total} done</span>
        {phone && <OpenIn app="galaxyfarm" path={sitter ? 'housesitter' : 'chores'} />}
      </div>
      <div className="meter"><i style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }} /></div>
      <div className="scroll" data-scroll>
        <Unavailable s={status} />
        {!off && !total && <p className="empty-note">No chores today.</p>}
        {total > 0 && doneCount === total && <div className="slot-done"><DoneCircle /><b>Every chore is done.</b></div>}
        {Object.entries(SLOTS).map(([k, [label, by]]) => {
          const items = chores.filter((c) => c.slot === k);
          if (!items.length) return null;
          const open = items.filter((c) => !done.includes(c.id));
          const late = k === 'owed' || hour >= by;
          if (!open.length) return k === 'owed' ? null : <div className="slot-done" key={k}><DoneCircle /><b>{label}</b> all done</div>;
          return (
            <div key={k}>
              <div className={`sh ${k === nowSlot ? 'is-now' : ''}`}>
                {label}
                {k === nowSlot && <span className="flag now">Now</span>}
                {late && <span className="flag late">Late</span>}
                <span className="by">{byText(k, by)}</span>
              </div>
              {open.map((c) => (
                <CheckRow key={c.id} checked={false} late={late} onToggle={() => onToggle(c)}>
                  {c.title}{sitter && c.detail && <small>{c.detail}</small>}
                </CheckRow>
              ))}
            </div>
          );
        })}
        {openTodos.length > 0 && (
          <div>
            <div className="sh">Tasks and schoolwork</div>
            {openTodos.map((t) => (
              <CheckRow key={t.key} checked={false} late={t.n < 0} onToggle={() => onToggleTodo(t)}>
                {t.name}<small>{[t.tag, t.n < 0 ? (t.n === -1 ? 'yesterday' : `${-t.n} days late`) : t.time].filter(Boolean).join(', ')}</small>
              </CheckRow>
            ))}
          </div>
        )}
        {doneCount > 0 && (
          <Fold open={folds.includes('chores')} onToggle={() => onFold('chores')} label="Done today" count={doneCount}>
            {doneItems.map((c) => <CheckRow key={c.id} checked onToggle={() => onToggle(c)}>{c.title}</CheckRow>)}
            {doneTodos.map((t) => <CheckRow key={t.key} checked onToggle={() => onToggleTodo(t)}>{t.name}</CheckRow>)}
          </Fold>
        )}
      </div>
    </section>
  );
}
