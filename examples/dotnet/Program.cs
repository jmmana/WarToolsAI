// Run from the repo root:  dotnet run --project examples/dotnet
using WarlockCode.WarToolsAI;

var kit = WarTools.Create(new WarToolsOptions { Preset = "minimal" });
var res = await kit.ExecuteAsync("time.now", new { timezone = "UTC" });
Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(res));
