-- German joins the catalog (LEARN_LANGUAGES in libs/models), and each account
-- remembers the language it learns (ADR 0013). A new language widens these
-- CHECKs again.

ALTER TABLE learn_cards DROP CONSTRAINT learn_cards_language_check,
  ADD CONSTRAINT learn_cards_language_check CHECK (language IN ('darija', 'german'));
ALTER TABLE learn_sources DROP CONSTRAINT learn_sources_language_check,
  ADD CONSTRAINT learn_sources_language_check CHECK (language IN ('darija', 'german'));
ALTER TABLE learn_set_members DROP CONSTRAINT learn_set_members_language_check,
  ADD CONSTRAINT learn_set_members_language_check CHECK (language IN ('darija', 'german'));

-- The language the learn pages show, chosen with the switch; it follows the
-- account across devices. NULL, or a set the account no longer may choose:
-- the first one of the catalog it may.
ALTER TABLE users ADD COLUMN learn_language TEXT CHECK (learn_language IN ('darija', 'german'));
