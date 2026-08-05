-- A proposal's "why doesn't an existing category cover this?" answer was being
-- stored in jtbd.guide_md, which is the PUBLIC guide rendered on the library
-- card and injected into every generated brief. Approving a proposal therefore
-- published the proposer's private reasoning as canonical guidance for every
-- tenant. Give it its own column, and move any existing answers across.
alter table jtbd add column proposal_rationale text;

update jtbd
   set proposal_rationale = guide_md,
       guide_md = null
 where status = 'proposed';
