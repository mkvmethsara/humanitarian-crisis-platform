using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using System.Security.Claims;

namespace HumanitarianPlatform.API.Hubs;

[Authorize]
public class CrisisHub : Hub
{
    public override async Task OnConnectedAsync()
    {
        var roles = Context.User?.Claims
            .Where(claim =>
                claim.Type == ClaimTypes.Role ||
                claim.Type == "role")
            .Select(claim => claim.Value)
            .Where(role => !string.IsNullOrWhiteSpace(role))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray() ?? Array.Empty<string>();

        foreach (var role in roles)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, role);
        }

        await base.OnConnectedAsync();
    }

    public async Task SendEmergencyUpdate(string updateMessage)
    {
        await Clients.All.SendAsync("ReceiveEmergencyUpdate", updateMessage);
    }
}
