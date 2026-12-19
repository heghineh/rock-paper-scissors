using System.Security.Cryptography;
using System.Text;

public static class GameRules
{
    public static string? Validate(string[]? moves)
    {
        if (moves is null || moves.Length < 3 || moves.Length % 2 == 0)
            return "Choose an odd number of moves, at least 3.";
        if (moves.Any(string.IsNullOrWhiteSpace))
            return "Every move needs a name.";
        if (moves.Select(x => x.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != moves.Length)
            return "Move names must be unique (ignoring capitalization).";
        return null;
    }

    // In circular order each move defeats the preceding (n−1)/2 moves.
    // Therefore Rock, Paper, Scissors keeps the familiar classic rules.
    public static string Result(int player, int computer, int count)
    {
        if (player == computer) return "draw";
        var distance = (player - computer + count) % count;
        return distance <= count / 2 ? "win" : "lose";
    }

    public static string Hmac(byte[] key, string move)
        => Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(move))).ToLowerInvariant();

    public static int[] WinsAgainst(int move, int n)
        => Enumerable.Range(0, n).Where(i => Result(move, i, n) == "win").ToArray();

    public static int[] Defeats(int move, int n)
        => Enumerable.Range(0, n).Where(i => Result(i, move, n) == "win").ToArray();
}

public static class GameTests
{
    public static void Run()
    {
        static void Check(bool condition, string label)
        {
            if (!condition) throw new Exception($"Test failed: {label}");
        }
        Check(GameRules.Result(1, 0, 3) == "win", "Paper beats Rock");
        Check(GameRules.Result(2, 1, 3) == "win", "Scissors beats Paper");
        Check(GameRules.Result(0, 2, 3) == "win", "Rock beats Scissors");
        foreach (var n in new[] { 3, 5, 7, 11, 101 })
        {
            for (int i = 0; i < n; i++)
            {
                Check(GameRules.WinsAgainst(i, n).Length == n / 2, $"wins, {n}/{i}");
                Check(GameRules.Defeats(i, n).Length == n / 2, $"losses, {n}/{i}");
                for (int j = 0; j < n; j++)
                {
                    var a = GameRules.Result(i, j, n);
                    var b = GameRules.Result(j, i, n);
                    Check(i == j ? a == "draw" : (a == "win" && b == "lose") || (a == "lose" && b == "win"), "antisymmetry");
                }
            }
        }
        Check(GameRules.Validate(new[] { "Rock", "Paper", "Scissors" }) is null, "valid config");
        Check(GameRules.Validate(new[] { "Rock", "Paper", "Scissors", "Fire" }) is not null, "even config");
        Check(GameRules.Validate(new[] { "Rock", "rock", "Fire" }) is not null, "duplicate config");
        Check(GameRules.Hmac(Encoding.ASCII.GetBytes("key"), "The quick brown fox jumps over the lazy dog") ==
              "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8", "known HMAC vector");
        var moves = new[] { "Rock", "Paper", "Scissors" };
        Check(HelpBot.LocalAnswer("Does Paper beat Rock?", moves)?.StartsWith("Yes") == true, "head to head bot");
        Check(HelpBot.LocalAnswer("What move wins against Rock?", moves)?.Contains("Paper") == true, "countermove bot");
        Check(HelpBot.LocalAnswer("What is bets possible strategy?", moves)?.Contains("uniform") == true, "strategy bot");
        Console.WriteLine("All game, HMAC and help bot checks passed.");
    }
}
