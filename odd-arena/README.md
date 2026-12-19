# Odd Arena
**Combined solution to both assignment parts:** customizable, provably fair one-player game + conversational game help.

## Stack
- C# / ASP.NET Core (.NET 8), Minimal API
- HTML, Bootstrap 5 CSS framework + custom CSS, vanilla JavaScript
- Render Docker web service, no player accounts or database

## Deploy (GitHub + Render, entirely in a browser)
1. Extract the ZIP. Create a new GitHub repository (for example, `odd-arena`).
2. In the new repository, choose **Add file → Upload files** (or **uploading an existing file** on an empty repository). Upload all contents of the extracted folder, including the `wwwroot` folder with its three files. Preserve their directory structure: `OddArena.csproj`, `Program.cs`, `GameRules.cs`, `HelpBot.cs`, `Dockerfile`, and `render.yaml` must be at the repo root, not inside an extra folder. The hidden ignore files are optional but recommended.
3. Commit the uploaded files.
4. Sign into https://dashboard.render.com/ using your account. Choose **New → Web Service**, connect your GitHub repository, and choose the **Docker** runtime. Select a name (e.g. `odd-arena-yourname`), leave the root directory blank, choose the **Free** instance type if available, and create/deploy the web service. No separate build or start command is needed; Render uses the included Dockerfile. Alternatively, use **New → Blueprint**, select the repository and deploy the included `render.yaml`.
5. Wait for the build to pass and the service to go live. In service settings, the health-check path can be set to `/health` (the Blueprint already configures it).
6. Open the public HTTPS `onrender.com` URL shown by Render. That single URL is the combined assignment submission. The game requires no registration or authentication.

Render's free services can sleep and take time to wake. A new visit always starts in the default Rock/Paper/Scissors configuration.

## Using the application
- Choose a move; the computer reveals its move and the outcome.
- Settings opens a separate modal. Edit move names, add two randomly named moves, remove moves, and drag the grip to reorder. Up and down buttons also support keyboard and touch reordering. Apply Settings is enabled only for valid configurations (odd count ≥ 3, distinct nonblank titles).
- View Rules shows the full winning and losing sets for the current order.
- The assistant understands questions such as “What beats Rock?”, “Does Paper beat Rock?”, “What does Osiris beat?”, “What is the best possible strategy?”, and “How can I verify HMAC?” Its answers use the exact same C# rule logic as the game.

## Rule definition
For a circular list of n moves, index i beats the previous (n−1)/2 moves. Equivalently, for player index p and computer index c, let d = (p−c+n) mod n:
- d = 0 → draw
- 1 ≤ d ≤ (n−1)/2 → player wins
- otherwise → player loses

For [Rock, Paper, Scissors], Paper beats Rock, Scissors beats Paper, and Rock beats Scissors. There is no strongest move because every move defeats exactly half of the other moves and loses to the remaining half. Reordering changes the relations.

## Fairness protocol
1. Server generates a uniformly random move index with `RandomNumberGenerator.GetInt32(n)` and an independent 256-bit random key.
2. Server sends a unique round ID and the lowercase hex HMAC-SHA256 of the UTF-8 move name using that binary key. The frontend **enables moves only after receiving the HMAC**.
3. Player sends the round ID and chosen index. Server returns the computer move, result, key in hex, and commitment. The round is consumed once. Unplayed round records expire after 15 minutes; no data is saved persistently.
4. Browser uses Web Crypto to calculate the HMAC independently, with the revealed key decoded from hex (not used as ASCII text), and compares it to the original commitment captured before selection. Expand **Inspect round proof** to see each value and repeat verification.
5. For independent verification outside the app, copy the revealed key and exact move message. With OpenSSL, run (replace KEY and MOVE):
   ```bash
   printf '%s' 'MOVE' | openssl dgst -sha256 -mac HMAC -macopt hexkey:KEY
   ```
   Compare the output digest with the pre-selection commitment. Preserve the exact UTF-8 spelling and spaces; do not append a newline.

HMAC demonstrates that the revealed computer move matches its earlier commitment, not that an untrusted server necessarily chose the move randomly. This implementation also uses a cryptographically secure uniform selection algorithm.

## AI assistant
The built-in rules-based NLP assistant is enabled by default and handles natural-language questions about the active move set without a paid API. It recognizes move names (including multi-word names), questions about counters and matchups, strategy, rules, and fairness. It calculates answers rather than relying on model guesses.

### Optional genuine language-model fallback
For more open-ended phrasing, the same assistant can call OpenAI's Responses API when the server has an API key. In Render, open the web service's **Environment** tab, add `OPENAI_API_KEY` as a secret and optionally `OPENAI_MODEL` (defaults to `gpt-5-mini`), then redeploy. Do **not** put a secret in GitHub or the JavaScript. Calls require an API account with usage access and may incur charges; the built-in assistant works without it. Only the question and ordered move names are sent, never hidden computer choices or secret HMAC keys. Known rule questions are answered locally and exactly; API failures fall back to the local assistant. The service rate-limits assistant requests. For a public graded submission without API spending, leave the key unset.

## Local run / automated tests
With .NET 8 SDK installed:
```bash
dotnet run
```
Open http://localhost:8080.
```bash
dotnet run -- --self-test
```
Checks classic rules, arbitrary odd counts through 101, symmetry, validation, RFC-style HMAC test vector, and example assistant intents. The Dockerfile automatically runs those tests during the build. To use Docker locally:
```bash
docker build -t odd-arena .
docker run --rm -p 10000:10000 odd-arena
```

Endpoints: `POST /api/round/start`, `POST /api/round/play`, `POST /api/help`, `GET /health`. All game endpoints accept JSON and do not require login.
