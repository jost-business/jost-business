-- Labels move from recordings to cards (ADR 0010): one reel holds words of
-- different topics. The recordings' labels are not carried over (the user
-- sets them again on the cards); recordings, cards and their sound stay.
CREATE TABLE learn_card_labels (
  card_id UUID NOT NULL REFERENCES learn_cards (id) ON DELETE CASCADE,
  label_id INTEGER NOT NULL REFERENCES learn_labels (id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, label_id)
);

-- Filtering by label goes from the label to its cards
CREATE INDEX learn_card_labels_label_idx ON learn_card_labels (label_id);

DROP TABLE learn_source_labels;
