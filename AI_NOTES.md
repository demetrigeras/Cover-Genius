# AI build notes and retrospective

Notes on how this prototype was built with Claude Code: what the process was, where the model or the docs were wrong, how each problem was caught, and what I would do differently next time.

## 1. How the build went

| Stage | What I asked for | What came out |
|---|---|---|
| Plan | A breakdown of the assignment, backend first, no code yet | Build order: confirm the API contract, one signed call, client, routes, UI, inspector |
| Domain | An explanation of Cover Genius, who pays whom, and what a quote is | Money flow and the meaning of each API call in insurance terms |
| Contract | Read the docs and confirm the flow; pointed out that my schema name was not in the docs | Offers API confirmed; schema fields found by probing the live sandbox |
| Skeleton | Next.js app with empty routes | Four stub routes returning "not implemented" |
| Backend | Real XCover calls in the routes | Signing client plus offer, confirm, opt-out and cancel, each run against the sandbox |
| Frontend | A page that calls the routes and shows the results | Checkout page with market switch, insurance card, basket, and API inspector |
| Tests | Unit tests for the calls | 21 tests with a mocked network |
| Verification | Re-check everything against the API reference pages | One missing field found and fixed |

## 2. Where the model or the docs were wrong, and how it was caught

This is the core of the "how did you validate generated code" answer.

| Problem | How it was caught | Fix |
|---|---|---|
| An earlier AI chat guessed the request fields and suggested there might be two API generations to choose from | Read the docs directly: only the Offers API applies | Dropped the guesses and worked from the docs and the live API |
| The docs do not list the fields for my schema (`travel-cse-interview`); they say the CSE defines them | First live call returned validation errors instead of a price | Sent deliberately wrong requests and read the error messages to map the schema |
| The docs say `partner` is optional | Sandbox replied "'partner' is a required property" | Always send it |
| The docs contradict themselves on signing: one page says SHA-256 over method, path and date; another says SHA-512 over the date only | Compared the pages, then tried it | The sandbox accepts SHA-512 over the date, so that is what the code does |
| Confirm was missing `policyholder.phone`, which the reference marks as required (nullable) | Line-by-line comparison of our requests with the reference pages | Send `phone: null` |
| The page created two offers on every load in development | Two identical rows in the API inspector on a screenshot | Turned off React strict mode's double-run |
| The model overwrote the generated Next.js config, which held the styling setup | The command output showed the original contents just before the overwrite | Restored the original and added only the one intended line |
| The model built the whole checkout page when I had asked for a page that displays the API results | Reviewing what was delivered against what I asked | Kept it, but it is the reason for "one scope per prompt" below |
| Unit tests failed with "failed to find the runner" | Ran the same tests from a second terminal, where they passed | Cause is a lowercase drive letter in Git Bash on Windows; run from PowerShell |

Sandbox behaviour that is not a bug in our code, but worth knowing:

- The offer is Europe-only; a US customer gets "Not an European customer country".
- Requesting Dutch (`nl`) still returns English content.
- `total_cost` appears to be read in the customer's currency, so the app sends a per-market trip cost. The GBP figure is a rough conversion, not a live rate.
- Some sandbox text is inconsistent (UK-resident wording on the NL offer, pound amounts and another airline's name in the confirmed policy).

## 3. Where I stepped in

- Asked for a plan before any code, and for the business model before the API.
- Noticed that `travel-cse-interview` was not in the docs and asked for a re-read. That led to probing the live API.
- Chose to settle the stack question (Go + React or Next.js) before building.
- Asked for unit tests.
- Found the API reference pages and asked for the code to be checked against them. That found the missing `phone` field.
- Asked for the flow as a tree diagram to check my own understanding of offer → confirm → cancel.

## 4. What I would do differently

| What I did | What I would do next time | Why |
|---|---|---|
| Pasted the API key and secret into the chat | Put them in `.env.local` myself and tell the model where they are | Secrets should never pass through a prompt, sandbox or not |
| Started from another AI's summary of the docs | Point the model at the exact docs pages (the reference and authentication pages) in the first prompt | The summary contained guesses; the reference pages were found late |
| Gave open instructions such as "do the second step without the API" | State what done looks like and where to stop: "scaffold with empty routes, nothing else" | Vague scope is how the model ended up building more than I asked for |
| Asked for tests after the code existed | Ask for tests in the same prompt as the code | Tests written alongside shape the code; tests written after only describe it |
| Checked the code against the reference at the end | Do that check right after the first working call | It would have caught the `phone` field before the route was written |
| Wrote CLAUDE.md partway through | Write it as soon as the contract is known, and update it after each verified endpoint | It keeps every later session working from verified facts |

The prompts I would use on a second run:

1. **Context first.** "Read the brief and the Offers API reference and authentication pages. No code. Give me a build plan, the endpoints we need, and what the docs leave unclear."
2. **Prove the connection.** "Credentials are in `.env.local`; never print them. Write one script that sends a signed create-offer call for AMS–JFK, 2 adults, NL/EUR. The docs don't list my schema's fields, so use the API's validation errors to find them. Stop at the first 200 and show me the body."
3. **Record the contract.** "Write CLAUDE.md with the signing recipe, endpoints, schema fields and sandbox quirks. Mark each endpoint verified or untested."
4. **Backend with tests.** "Build the signing client and the four routes, each returning the response plus a debug record with credentials masked. Write unit tests with a mocked network. Run each route against the sandbox and show the results. No frontend."
5. **Check against the reference.** "Compare every request we send with the reference pages. List anything required that we don't send and anything the docs contradict themselves on."
6. **Frontend with scope.** "One checkout page: market switch, trip, insurance card rendered only from the API response, add/decline, basket, mock pay, and a panel with every call's raw request and response. If the offer fails, hide the card. Show me a screenshot."
7. **Review.** "Review for secrets reaching the browser and unsafe input in URLs, then write the README."

## 5. Angles for the presentation

- **The live API is the source of truth.** Three times the docs and the sandbox disagreed (schema fields, `partner`, the signing algorithm). The method was the same each time: make the call, read the response, record what is true. The API inspector in the demo is that method made visible.
- **Verification in layers.** Live calls for behaviour, unit tests for our own logic (signing, masking, input checks), and a comparison against the reference for completeness. Each layer caught something the others did not.
- **AI for speed, judgement from me.** The model wrote the code quickly; the decisions that mattered were mine: plan first, question the missing schema, ask for tests, go back to the reference.
- **Honest about misses.** The overwritten config and the over-built frontend are small, but they show I review what the model does instead of accepting it.
- **What this means for KLM.** A new engineer with no prior knowledge of XCover got from credentials to a working, tested integration of four endpoints in a short time. That is direct evidence for the "limited development capacity" concern.
