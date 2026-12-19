-- Learn SRS is granted per learner and set (ADR 0017): the admin turns it on
-- for a member on the admin page. Off for everyone at first, also for the
-- members there are: the schedule is not offered for now. Progress in
-- learn_progress stays and goes on where it was once SRS is on again.
ALTER TABLE learn_set_members ADD COLUMN srs BOOLEAN NOT NULL DEFAULT false;
