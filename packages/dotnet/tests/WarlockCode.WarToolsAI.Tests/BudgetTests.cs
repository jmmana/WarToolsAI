using System;
using System.Threading.Tasks;
using WarlockCode.WarToolsAI;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class BudgetTests
    {
        private static WarTools Make(BudgetOptions? b) => WarTools.Create(new WarToolsOptions
        {
            Enable = new[] { "time.now" },
            Runtime = new RuntimeOptions { Approval = new ApprovalOptions { Mode = "off" }, Budget = b }
        });

        [Fact]
        public async Task MaxCallsExhausts()
        {
            var w = Make(new BudgetOptions { MaxCalls = 2 });
            var a = await w.ExecuteAsync("time.now");
            Assert.True(a.Ok);
            Assert.Equal(1, a.Meta.CallsUsed);
            Assert.Equal(1, a.Meta.CallsRemaining);
            await w.ExecuteAsync("time.now");
            var c = await w.ExecuteAsync("time.now");
            Assert.False(c.Ok);
            Assert.Equal("BUDGET_EXCEEDED", c.Error!.Code);
            Assert.Equal(2, c.Meta.CallsUsed);
            Assert.Equal(0, c.Meta.CallsRemaining);
        }

        [Fact]
        public async Task CostFnAndOff()
        {
            var w = Make(new BudgetOptions { MaxCost = 5, CostFn = (t, i) => 3 });
            Assert.True((await w.ExecuteAsync("time.now")).Ok);
            Assert.Equal("BUDGET_EXCEEDED", (await w.ExecuteAsync("time.now")).Error!.Code);
            Assert.Null((await Make(null).ExecuteAsync("time.now")).Meta.CallsUsed);
            Assert.Throws<ArgumentException>(() => Make(new BudgetOptions { MaxCalls = 0 }));
        }
    }
}
