-- Lets a contributor remove their own tool review.
--
-- tool_reviews had insert and update policies but no delete one, so before
-- this a delete matched no rows and silently succeeded — there was no way to
-- retract a review short of editing it into something meaningless.
--
-- Scoped exactly like contribute_tool_review_update: `created_by = auth.uid()`
-- and nothing else. There is no `with check` because DELETE has no resulting
-- row to re-pin.
--
-- Note the interaction with contribute_tool_delete on `tools`, which permits a
-- tool's creator to delete it only while nobody else has reviewed it. Removing
-- your own review of someone else's tool can therefore make that tool
-- creator-deletable again — the same behaviour that policy always had, now
-- reachable after submission rather than only during a failed one. Left as is
-- deliberately.
create policy contribute_tool_review_delete on tool_reviews for delete to authenticated
  using (created_by = auth.uid());
