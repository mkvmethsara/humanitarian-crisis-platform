using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace HumanitarianPlatform.API.Hubs;

[Authorize]
public class CrisisHub : Hub
{
    public async Task SendEmergencyUpdate(string updateMessage)
    {
        await Clients.All.SendAsync("ReceiveEmergencyUpdate", updateMessage);
    }
}
