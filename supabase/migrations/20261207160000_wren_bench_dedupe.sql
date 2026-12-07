-- Wren's bench held ~20 near-identical cards about two subjects (periodical cicadas, phyllotaxis).
-- Keep one card per subject; the rest are removed. Reversible: every row is copied to brain.workshop_backup_20261207 first.
create table if not exists brain.workshop_backup_20261207 as select * from brain.workshop;

delete from brain.workshop
where status = 'brainstorming'
  and key in (
    'vogel-divergence-vs-timing', 'douady-couder-field-check', 'phyllotaxis-field-check', 'phyllotaxis-dc-vs-inhibition-test', 'phyllotaxis-g-derivation',
    'cicada-prime-cycle-field-check', 'cicada-prime-cycle-emergence-models', 'cicada-prime-cycle-models', 'cicada-13-vs-17-year-alignment',
    'cicada-overlap-split', 'cicada-prime-cycle-field-counts', 'cicada-prime-cycle-record-density', 'cicada-prime-cycle-census-test',
    'prime-cycle-field-test', 'bench-cicada-prime-cycles', 'prime-cycle-field-count-test', 'magicicada-prime-cycle-models',
    'wren.cicada-prime-cycle-question', 'cicada-prime-cycles-field-check'
  );
-- Undo: insert into brain.workshop select * from brain.workshop_backup_20261207 on conflict do nothing;
