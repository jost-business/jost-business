# 0021. Estimate meals with a local and a hosted model side by side

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** Jost
- **Scope:** new `ollama` service in `docker-compose.yml`, `apps/api` (meal
  estimates), the Meals app (`docs/meals/spec.md`)

## Context

Meals, a calorie counter, should turn a photo of a plate into foods, grams and
nutrients. The total calories matter most;
sugar per meal comes second, as information. Running a language model on our
own server is a learning goal in itself. After that, moving to a hosted model
is likely if it proves more accurate.

The server has 6 vCPUs (AVX2), 12 GB RAM of which about 10 GB are free, no
swap and no GPU. It also runs the whole site.

Two models were tested there on 2026-12-29 with Ollama (4 CPUs, 9 GB limit)
and ten photos from Nutrition5k, whose foods were weighed (36 foods, a gram of
oil left out):

|                                         | Qwen3-VL 4B | Qwen3-VL 8B |
| --------------------------------------- | ----------- | ----------- |
| Foods recognised                        | 32 of 36    | 33 of 36    |
| Average error per recognised food       | 39 g        | 36 g        |
| Average error of a plate's total weight | 32 %        | 36 %        |
| All plates together                     | 22 % over   | 33 % over   |
| Average error of a plate's calories     | 36 %        | 39 %        |
| Calories of all plates together         | 29 % over   | 37 % over   |
| Time per photo                          | 2 min 20 s  | 3 min 40 s  |
| Container memory after its ten photos   | 5.8 GB      | 8.4 GB      |

The calories are the models' grams times the calories per gram of each food;
for foods they named wrongly, common table values were used.

Both name foods well and weigh them badly. Wrong grams cost most where a food
is rich: 150 g instead of 61 g of almonds is about 500 kcal too much, 200 g
instead of 52 g of broccoli only about 50. Some mix-ups count too: the 4B took
cauliflower for 200 g of potatoes, about 150 kcal too much. Asked in text, the
4B also called corn flakes very sugary, so it is no source for nutrient
values. Ten photos show a direction, not a precise ranking.

## Decision drivers

- The day's total calories are as right as possible with little effort.
- The model can be exchanged, for a hosted one too, without touching the UI
  or the services around it.
- The site keeps running while a photo is estimated.
- It teaches how to run, measure and replace a model.
- Privacy: who gets to see the meal photos.
- Low running cost.

## Options

### Option A: Qwen3-VL 4B on the server

- Good, because it recognises about as much as the 8B, in two thirds of the
  time and with memory to spare.
- Good, because photos do not leave the server and a photo costs nothing.
- Bad, because a photo takes over two minutes, and mix-ups are to be expected.

### Option B: Qwen3-VL 8B on the server

- Good, because it recognised the cauliflower.
- Bad, because it is slower, its calories were no better in the test, and at
  8.4 GB it leaves too little for the site on a server without swap.

### Option C: a larger model on a second server

Qwen3-VL 30B-A3B needs about 48 GB RAM.

- Good, because it may recognise more. Not tested.
- Bad, because it costs about €29 a month and a second server to look after,
  before we know that recognition is what holds the app back.

### Option D: a hosted model such as Claude

- Good, because it needs no memory here, and probably answers faster and
  better. Not tested; estimated at 2–3 US cents per photo.
- Good, because nothing has to be run and updated.
- Bad, because every meal photo goes to another company.
- Bad as the first step, because we would not learn how to run a model
  ourselves.

### Option E: A and D side by side

Every photo goes to both models.

- Good, because the same real meals show which one is more accurate, without
  a separate test.
- Good, because a suggestion is there quickly, and if one model fails the
  other still answers.
- Bad, because it has the costs of both: memory and minutes here, 2–3 US cents
  per photo and photos leaving the server there.

### Option F: no model, foods picked by hand

- Good, because it is exact and simple.
- Bad, because typing in every meal is what makes people stop. It is still
  needed as the fallback.

## Decision

Chosen: **Option E**, with Qwen3-VL 4B as the local model, until the numbers
say which one stays. The 4B fits next to the site, and Option B's extra cost
bought no better calories. The hosted model is a Claude model at first.

- **One interface, two implementations.** The API talks to a `MealEstimator`:
  photo and hint in, foods and grams out. One implementation calls Ollama, one
  the hosted model through its official SDK. A setting of the API, read at start, lists which ones run
  (`MEAL_ESTIMATORS=hosted,ollama`), so either can be turned off without a new
  build. Tests use a third, fake one.
- **Nothing else knows the model.** Prompt, answer format and errors of a
  provider stay inside its implementation. The app behaves the
  same whichever runs: it shows "Estimating" until the first result is there,
  and only the comparison names the models. Each model has a
  background job of its own, so neither waits for the other.
- **Same photo, same prompt, both models.** Each estimate stores model, prompt
  version, duration and cost. The first in the list fills the check page; if
  it fails, the next one does. The other never changes what the user is
  editing. After confirming, the meal shows both next to the confirmed
  calories.
- **Weighed meals decide.** Whoever corrects a suggestion stays close to it, so
  confirmed meals favour the model that was shown. A meal can therefore be
  marked as weighed, and only those count for the choice.
- **No question before a photo goes out.** The app is for a few invited
  accounts who know that photos go to a provider. Should others join, this
  has to be decided again.
- **The model names foods and grams, nothing else.** Energy, protein, fat,
  carbohydrates, sugar and fibre are looked up in the Swiss Food Composition
  Database (V7.1), imported into Postgres.
- **A person confirms.** A meal counts only after its owner has checked foods
  and grams. If a name has no clear match in the table, the app offers
  choices instead of picking one.
- **Runtime:** Ollama as a service in Docker Compose, image version pinned,
  model `qwen3-vl:4b-instruct` (3.3 GB, Apache 2.0) in a volume. Answers
  follow a JSON schema (`format` in `/api/chat`), and the API validates them
  again.
- **Limits:** 4 CPUs, 7 GB memory, one request at a time. If the model fails
  or runs out of memory, only its container is affected.
- **Closed network:** Ollama's API has no login. It gets no published port
  and a network of its own, shared only with the API and without a way to the
  internet (`internal: true`). `OLLAMA_NO_CLOUD=1` turns off cloud models. The
  model is pulled once by a temporary container on the same volume.
- **Estimates run in the background.** The meal is saved at once; a job in
  Postgres is claimed with `FOR UPDATE SKIP LOCKED`, one at a time per model. The
  existing event stream tells the owner's open tabs that the result is there.

## Consequences

- Good: photo, estimate and correction are stored apart. The corrections show
  how good the model is on real meals and can later become examples in the
  prompt or training data.
- Good: once the choice is made, turning a model off is a setting. Without the
  local one the `ollama` service can be stopped and its memory is free again.
- Bad: two implementations to build at once and to keep working.
- Bad: about 4–6 US dollars a month for 200 photos (estimated).
- Bad: a hosted model needs an API key on the server, a spending limit and a
  look at how long the provider keeps the photos.
- Bad: the local model needs about 2.5 minutes per photo, and photos queue.
  The app must be usable without waiting.
- Bad: the user corrects grams often. Correcting has to be the fastest
  screen of the app.
- Bad: confirmed values are still estimates, and the app says so.
- Bad: a deployment builds images on the same server. Check that a build and
  a loaded model fit into memory together, or stop the model first.
- Follow-up: measure smaller photos. With the 8B, a photo's answer took under
  30 s of 3.5 minutes; nearly all the rest went before the first word.
- Follow-up, done: `apps/api/src/cli/evaluate-models.ts` measures any model on
  twenty weighed meals of Nutrition5k with the app's own photo size, prompt and
  food table, so every new model or prompt is measured the same way
  (`DEPLOYMENT.md`, "Trying another model"). First run on 2026-12-31:

  |                                   | Qwen3-VL 4B    | Qwen3.5 4B, not thinking | Claude Opus 5.6 |
  | --------------------------------- | -------------- | ------------------------ | --------------- |
  | Answered                          | 20 of 20       | 20 of 20                 | 20 of 20        |
  | Calories off per meal             | 182 kcal, 52 % | 142 kcal, 57 %           | 121 kcal, 57 %  |
  | The same without one meal (below) | 188 kcal, 52 % | 102 kcal, 31 %           | 95 kcal, 41 %   |
  | Calories of all meals             | 40 % over      | 18 % over                | 8 % over        |
  | Weight off per meal               | 58 %           | 28 %                     | 26 %            |
  | Closest of the three in calories  | 5 of 20        | 7 of 20                  | 8 of 20         |
  | Foods the app would ask about     | 23             | 15                       | 27              |
  | Time per photo (median)           | 140 s          | 52 s                     | 2 s             |
  | Cost per photo                    | –              | –                        | 0.6 US cents    |

  Between the two local ones, Qwen3.5 was closer on 13 of the 20 meals. The meal
  left out in the second row is "chia pudding", which is not in the food table:
  the script takes the likeliest food, dry chia seeds, where the app asks.
  Claude names foods best, and its more precise names are matched worst.
  Qwen3.5 leaves out small foods more often. Twenty photos still show a
  direction, not a precise ranking.

- Changed on 2026-12-31: the local model is `qwen3.5:4b` (3.3 GB, Apache 2.0)
  instead of `qwen3-vl:4b-instruct`, because of these numbers. It would think
  before it answers, so the request turns that off (`think: false`). The
  local and the hosted model keep running side by side; weighed meals of our
  own still decide.
- Changed on 2026-12-31: the search in the food table reads a name as a food
  and its details, since "apple, raw, with skin" had led to poultry with skin.
  The same answers as above, matched again:

  |                               | Qwen3-VL 4B    | Qwen3.5 4B     | Claude Opus 5.6 |
  | ----------------------------- | -------------- | -------------- | --------------- |
  | Calories off per meal         | 173 kcal, 50 % | 103 kcal, 34 % | 67 kcal, 24 %   |
  | Calories of all meals         | 42 % over      | 10 % over      | 1 % under       |
  | Closest of the three          | 6 of 20        | 5 of 20        | 9 of 20         |
  | Foods the app would ask about | 7              | 3              | 8               |

  The rules were written with these names at hand, so everyday meals will gain
  less. Part of the first table's error was ours, not the models', and it hid
  most of Claude's lead. Results from before and after this change do not
  compare.

- Bad: memory grows from photo to photo. Qwen3-VL 4B reached the 7 GB limit at
  the 16th photo in a row and was killed; asked again, it answered. Qwen3.5 4B
  stood at 6 GB after its twenty.
- Follow-up: after about 30 weighed meals, compare both models by the error in
  calories per meal, then sugar, and choose. A photo alone does not show
  weight, so the hosted model may recognise more and still weigh badly.

## Links

- `docs/meals/spec.md`
- [ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md): access
  and the event stream.
- Nutrition5k (CC BY 4.0):
  https://github.com/google-research-datasets/Nutrition5k
- Ollama structured outputs:
  https://docs.ollama.com/capabilities/structured-outputs
- Swiss Food Composition Database: https://naehrwertdaten.ch
