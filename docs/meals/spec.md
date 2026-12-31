# Meals app: decisions and draft specification

A calorie counter as a PWA at `/meals/`: take a photo of a plate, check what
the app recognised, see the day's nutrients. Status: **slices 1 to 3 are
built** and deployed (2026-12-30); the rest is a draft.
The model behind it is [ADR-0021](../adr/0021-estimate-meals-with-a-local-and-a-hosted-model.md)
(Accepted).

## Decided with the user

- Name "Meals", at `/meals/`. A PWA, because it has to run on iPhone and
  Android.
- For a few invited accounts, each with meals of its own. The admin may see everything.
- **Total calories come first**. Sugar per meal
  comes second, as information. As many other nutrient values as possible.
- The daily goal is one number each user types in: the calories not to go over.
  Protein, sugar and all other values are shown without a goal.
- **Two models side by side from the start:** a local one on our own server,
  because learning how is a main goal, and a hosted one to compare it with.
- **Switchable:** a setting turns either of them off, without changes to UI or
  services. The user may well keep only the hosted one later.
- Try it on the existing server before paying for a bigger one.
- Weighing about 30 meals to measure the app comes later, not at the start.
- An admin turns the app on per account, like Learn SRS (ADR 0017).
- Photos are kept until their meal is deleted.
- **A new meal always starts with a photo.** There is no separate way to enter
  one by hand; what the model suggests can be corrected. The one exception is
  eating a saved meal again (2026-12-30): it takes the old photo along.
- English only: the UI, the food names and the search.
- State through SignalStore events, as in Learn (ADR 0006).

Slice 1 follows the sections below. What belongs to later slices stays a
proposal until the user accepts it.

## Principles

1. **The model suggests, the user decides, the food table calculates.** Only
   confirmed meals count.
2. **Correcting is the main screen.** In the first test both models were
   about 35 g off per food. If fixing that takes long, nobody uses the app.
3. **Nothing waits for the model.** The local one takes a minute or more, the hosted one
   probably seconds. The meal is saved at once, and the app can be closed.
4. **Honest numbers.** Values are shown as "about". A value the food table
   does not have is shown as missing, never as 0.
5. **Information, not advice.** The app counts and shows; it gives no health
   advice.
6. **The flow does not depend on the model.** Only the comparison names them.

## Main flow

1. **Add:** take or choose a photo, with an optional hint ("cauliflower,
   400 g, fried in oil").
2. **Wait or leave:** the meal appears in the day as "Estimating". The result
   arrives over the event stream; the app may be closed meanwhile.
3. **Check:** one row per food with its name, grams, calories and sugar, and
   the meal's totals, which follow every change at once.
   - The foods with the most calories come first: that is where a wrong
     weight costs most.
   - Change grams with −/+ in steps of 10 or type them.
   - Change the food: likely alternatives first, then search.
   - Remove a row, add a row.
   - A food without a clear match has to be chosen before confirming.
4. **Confirm:** the meal counts for the day it was eaten. If its foods were
   weighed, one tick says so.
5. **Compare:** the meal shows what each model had said next to the confirmed
   calories. The slower estimate is added when it arrives and never changes
   what was entered.

If every estimate fails, the meal stays with its photo and offers "Try again".
Foods can still be added on its check page.

## Pages

| Page        | Path              | Shows                                                                                           |
| ----------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| Day         | `/meals/`         | Calories against the goal, the day's total of every nutrient, each meal with calories and sugar |
| Add         | `/meals/add`      | Photo, hint, time                                                                               |
| Check, edit | `/meals/:id`      | Photo, foods, grams, nutrients, both estimates                                                  |
| Settings    | `/meals/settings` | Daily goal, the way to the models                                                               |
| History     | `/meals/history`  | A week or a month: each day against its goal, every nutrient of an average day                  |
| Models      | `/meals/models`   | How far each model was off on the weighed meals, over all and per meal                          |

## Nutrients

Shown first: energy (kcal), then sugar per meal and day. Then available
carbohydrates, protein, fat, fibre. All other values of the food table (vitamins, minerals and so on) follow below,
for a meal and for the day. Nothing the table has is left out.

**Source:** the Swiss Food Composition Database V7.1 (about 1,200 foods, four
languages, free to use with the source named). Its columns include energy, fat,
available carbohydrates, sugar, starch, fibre and protein. If too many foods
are missing, the German BLS 4.0 (7,140 foods, CC BY 4.0) is the next
candidate; whether it lists sugar still has to be checked.

- A CLI script imports the file with its English names; another language can be
  added later by importing again. Version and source are stored with each food.
- A confirmed meal keeps the values it was confirmed with, so a later version
  of the table does not change old days.
- Raw and cooked are different foods (100 g of cooked rice has about a third
  of the carbohydrates of raw rice). The model sees the food as served, so the
  cooked entry is suggested first.
- Oil, butter, sauces and sugar in drinks are hard to see. The check page asks
  for them with one tap instead of guessing. A tablespoon of oil alone is
  about 100 kcal.

## Data

Migration `021_meals.sql`. `meal_users` says for which accounts the app is on.

| Table            | Holds                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `foods`          | The imported food table: English name, values per 100 g, source, current or not          |
| `meals`          | Owner, time and local date eaten, hint, photo, status, when confirmed, weighed or not    |
| `meal_estimates` | One run of a model: model, prompt version, raw answer, duration, cost, error, job status |
| `meal_items`     | What the user confirmed: food, grams, values at that moment, the suggestion it was from  |
| `meal_goals`     | A user's daily calorie goal, with the day it starts                                      |

Estimate and confirmed items stay apart: the difference between them is how
we measure the model.

**Learning from corrections**, in this order:

1. The app remembers them: "when it said rice, you chose cauliflower rice" puts
   that food first next time. No model is changed.
2. Good examples go into the prompt.
3. Fine-tuning (LoRA) on a rented GPU, only with several hundred weighed
   meals.

## Access and privacy

- A meal, its photo and its estimates are seen by their owner and by an
  admin, not by other accounts. In the model: a type `meal` with
  `can_view: owner or admin from parent`, and rows for it in the matrix.
- Photos are converted with sharp like every upload, which removes the
  location. They are served by the API after a check, never directly by nginx.
- The photo and the hint go to the hosted model's provider. The app does not
  ask about it (decided by the user). Name and account are never sent.
- The hint and any text in the photo are untrusted input for the model. It has
  no tools, and its answer is only a list of foods and grams, checked against
  the schema.
- Deleting a meal deletes its photo and estimates; deleting an account deletes
  all its meals.
- Before the app is used every day: a nightly backup off the server, encrypted,
  and one tested restore. If more accounts join, access by
  the admin and photos sent to a provider have to be decided again.

## Building blocks

- `apps/meals` (PWA, own container, following ADR 0002),
  `libs/meals/state`, `libs/meals/feature`, `libs/meals/ui`,
  `apps/meals-e2e`. Ports: 3014 in Compose, 4315 for `nx serve`.
- State through SignalStore events, like Learn (ADR 0006).
- The notice about a new version of the app is shared with Learn
  (`withAppUpdate` in `libs/shared`).
- API: routes under `/meals`, migrations from `021`, the interface
  `MealEstimator` with implementations for Ollama and a hosted model, listed in
  a setting, and a fake for tests (ADR 0021).
- A new event `meals-changed` on the existing stream. It names no meal; the app
  loads its list again.
- One worker per model in the API process: a new photo wakes them up, no
  polling. At start they pick up what was left over from before.

## Slices

1. **Photo to calories:** food table, photo upload, `MealEstimator` with the
   hosted model and Ollama, background jobs, check page, day and goal, both
   estimates on the meal. **Built.** An admin can open any meal by its address;
   an overview of the meals of others is still missing.
2. **Measuring:** an overview of both models over the weighed meals (error in
   calories per meal, then sugar, time, cost), smaller images. **Built.** Then
   weigh about 30 meals and choose.
   - Only complete sums are compared. A failed answer, or one with a food the
     table cannot settle, is counted next to the numbers, not mixed in.
   - A meal whose note names a weight does not count: the models trust the note.
     Write what the photo hides ("fried in oil"), not the grams, when weighing.
   - The size of the photo is a setting (`MEAL_PHOTO_EDGE`), stored with each
     estimate. Another size, prompt or model is measured by itself.
   - The admin's overview covers the weighed meals of all accounts.
3. **Every day:** remembered corrections, week and month. **Built.**
   - Remembered: the food the user last chose for a model's words takes the
     place of a clear match next time, and the row says so. Where no food is
     clear it only comes first among the choices. From their own meals only;
     comparing the models ignores it.
   - An average day counts only days that are over with all meals checked.
   - Eat again: a confirmed meal is added once more for now, with its photo,
     foods and weights, and opens for changes. No model is asked, so it does
     not count in the comparison.
4. **Later:** barcodes (Open Food Facts; its licence, ODbL, has to be checked
   first; Safari has no `BarcodeDetector`), photos taken offline.

Done for slice 1 means: a photo from an iPhone and an Android phone becomes a
confirmed meal, the site stays responsive meanwhile, and stopping the model
container breaks nothing but the estimate.
