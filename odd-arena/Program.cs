using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;

if (args.Contains("--self-test"))
{
    GameTests.Run();
    return;
}

var builder = WebApplication.CreateBuilder(args);
var port = Environment.GetEnvironmentVariable("PORT");
builder.WebHost.UseUrls($"http://0.0.0.0:{(string.IsNullOrEmpty(port) ? "8080" : port)}");
builder.Services.AddMemoryCache(options => options.SizeLimit = 10000);
builder.Services.AddHttpClient<HelpBot>(client => client.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddFixedWindowLimiter("rounds", limits =>
    {
        limits.PermitLimit = 180;
        limits.Window = TimeSpan.FromMinutes(1);
        limits.QueueLimit = 0;
    });
    options.AddFixedWindowLimiter("model", limits =>
    {
        limits.PermitLimit = 15;
        limits.Window = TimeSpan.FromMinutes(1);
        limits.QueueLimit = 0;
    });
});
var app = builder.Build();
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    if (context.Request.Path.StartsWithSegments("/api"))
        context.Response.Headers["Cache-Control"] = "no-store";
    await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRateLimiter();

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

// This lock makes a round single-use even when requests arrive concurrently.
var roundLock = new object();
app.MapPost("/api/round/start", (StartRequest request, IMemoryCache cache) =>
{
    var error = GameRules.Validate(request.Moves);
    if (error is not null) return Results.BadRequest(new { error });
    var moves = request.Moves!.Select(x => x.Trim()).ToArray();
    var i = RandomNumberGenerator.GetInt32(moves.Length);
    var key = RandomNumberGenerator.GetBytes(32);
    var id = Guid.NewGuid().ToString("N");
    // The move is fixed before the HMAC is returned to the client.
    var commitment = GameRules.Hmac(key, moves[i]);
    var round = new Round(moves, i, key, commitment);
    cache.Set(id, round, new MemoryCacheEntryOptions
    {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(15),
        Size = 1
    });
    return Results.Ok(new { roundId = id, commitment });
}).RequireRateLimiting("rounds");

app.MapPost("/api/round/play", (PlayRequest request, IMemoryCache cache) =>
{
    if (string.IsNullOrEmpty(request.RoundId))
        return Results.BadRequest(new { error = "Start a new round first." });
    Round round;
    lock (roundLock)
    {
        if (!cache.TryGetValue<Round>(request.RoundId, out var found) || found is null)
            return Results.Conflict(new { error = "This round has expired or already been played. Start a new round." });
        if (request.PlayerIndex < 0 || request.PlayerIndex >= found.Moves.Length)
            return Results.BadRequest(new { error = "Invalid player move." });
        round = found;
        cache.Remove(request.RoundId);
    }
    var result = GameRules.Result(request.PlayerIndex, round.ComputerIndex, round.Moves.Length);
    return Results.Ok(new
    {
        playerMove = round.Moves[request.PlayerIndex],
        computerMove = round.Moves[round.ComputerIndex],
        computerIndex = round.ComputerIndex,
        result,
        key = Convert.ToHexString(round.Key).ToLowerInvariant(),
        commitment = round.Commitment,
        message = round.Moves[round.ComputerIndex]
    });
});

app.MapPost("/api/help", async (HelpRequest request, HelpBot bot, CancellationToken ct) =>
{
    var error = GameRules.Validate(request.Moves);
    if (error is not null) return Results.BadRequest(new { error });
    var question = request.Question?.Trim();
    if (string.IsNullOrWhiteSpace(question) || question.Length > 1000)
        return Results.BadRequest(new { error = "Enter a question of 1–1000 characters." });
    var moves = request.Moves!.Select(x => x.Trim()).ToArray();
    var answer = await bot.AnswerAsync(question, moves, ct);
    return Results.Ok(answer);
}).RequireRateLimiting("model");

app.Run();

record StartRequest(string[]? Moves);
record PlayRequest(string? RoundId, int PlayerIndex);
record HelpRequest(string? Question, string[]? Moves);
record Round(string[] Moves, int ComputerIndex, byte[] Key, string Commitment);
