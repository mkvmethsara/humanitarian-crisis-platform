using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using System.Text;
using HumanitarianPlatform.API.Data;
using HumanitarianPlatform.API.Enums;
using HumanitarianPlatform.API.Hubs;
using HumanitarianPlatform.API.Models;
using HumanitarianPlatform.API.Services;
using Microsoft.AspNetCore.Identity;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Connection string 'DefaultConnection' was not found.");

builder.Services.AddDbContext<ApplicationDbContext>(options =>
{
    options.UseSqlServer(connectionString, sqlOptions =>
    {
        sqlOptions.EnableRetryOnFailure(
            maxRetryCount: 5,
            maxRetryDelay: TimeSpan.FromSeconds(10),
            errorNumbersToAdd: null);
    });
});
builder.Services
    .AddIdentityCore<User>()
    .AddRoles<IdentityRole<Guid>>()
    .AddEntityFrameworkStores<ApplicationDbContext>();

var jwtSettings = builder.Configuration.GetSection("Jwt");
var key = jwtSettings["Key"] ?? throw new InvalidOperationException("JWT key is not configured.");

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSettings["Issuer"] ?? "HumanitarianPlatform.API",
        ValidAudience = jwtSettings["Audience"] ?? "HumanitarianPlatform.API",
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key))
    };
    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            var accessToken = context.Request.Query["access_token"];
            var requestPath = context.HttpContext.Request.Path;

            if (!string.IsNullOrEmpty(accessToken) &&
                requestPath.StartsWithSegments("/crisishub"))
            {
                context.Token = accessToken;
            }

            return Task.CompletedTask;
        }
    };
});
builder.Services.AddAuthorization();
var permitLimit = builder.Configuration.GetValue("RateLimiting:PermitLimit", 10);
var windowSeconds = builder.Configuration.GetValue("RateLimiting:WindowSeconds", 60);
builder.Services.AddRateLimiter(options =>
{
    options.AddPolicy("FixedWindowPerIp", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = permitLimit,
                Window = TimeSpan.FromSeconds(windowSeconds),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, cancellationToken) =>
    {
        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        await context.HttpContext.Response.WriteAsync("Too many requests.", cancellationToken);
    };
});
builder.Services.AddSignalR();
builder.Services.AddCors();

builder.Services
    .AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    });
builder.Services.AddScoped<IAiDecisionService, AiDecisionService>();
builder.Services.AddScoped<IAnomalyDetectionService, AnomalyDetectionService>();
builder.Services.AddTransient<TransientHttpRetryHandler>();
builder.Services.AddHttpClient("Gemini")
    .AddHttpMessageHandler<TransientHttpRetryHandler>();
builder.Services.AddHttpClient<ICrisisClassificationService, CrisisClassificationService>()
    .AddHttpMessageHandler<TransientHttpRetryHandler>();
builder.Services.AddScoped<IResourceMatchingService, ResourceMatchingService>();
builder.Services.AddScoped<IDemandForecastingService, DemandForecastingService>();
builder.Services.AddScoped<IGeographicalCoverageService, GeographicalCoverageService>();
builder.Services.AddHttpClient<IRoutingService, OsrmRoutingService>(client =>
{
    client.BaseAddress = new Uri("https://router.project-osrm.org/");
    client.Timeout = TimeSpan.FromSeconds(5);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HumanitarianCrisisPlatform/1.0");
});
builder.Services.Configure<SmtpSettings>(builder.Configuration.GetSection("Smtp"));
builder.Services.Configure<SmsSettings>(builder.Configuration.GetSection("Sms"));
builder.Services.AddTransient<ISmtpMailSender, SmtpMailSender>();
builder.Services.AddHttpClient<ISmsNotificationService, SmsNotificationService>();
builder.Services.AddScoped<INotificationTemplateService, NotificationTemplateService>();
builder.Services.AddScoped<SmtpEmailNotificationService>();
builder.Services.AddScoped<IEmailNotificationService>(serviceProvider =>
    serviceProvider.GetRequiredService<SmtpEmailNotificationService>());
builder.Services.AddScoped<IAdminUserOnboardingService, AdminUserOnboardingService>();
builder.Services.AddScoped<INotificationDeliveryService>(serviceProvider =>
    serviceProvider.GetRequiredService<SmtpEmailNotificationService>());
builder.Services.AddSingleton<INotificationQueueService, NotificationQueueService>();
builder.Services.AddScoped<INotificationDispatcher, NotificationDispatcher>();
builder.Services.AddHostedService<NotificationBackgroundWorker>();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo { Title = "Humanitarian Crisis Platform API", Version = "v1" });

    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        In = ParameterLocation.Header,
        Description = "Enter 'Bearer' [space] and then your JWT token."
    });

    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

var app = builder.Build();

var webRoot = app.Environment.WebRootPath
    ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
Directory.CreateDirectory(Path.Combine(webRoot, "uploads", "evidence"));
Directory.CreateDirectory(Path.Combine(webRoot, "uploads", "volunteers"));
app.Environment.WebRootPath = webRoot;

var bootstrapCoordinatorEmail = BootstrapCoordinatorIdentity.GetEmail(builder.Configuration, builder.Environment);
var bootstrapCoordinatorPassword = builder.Configuration["BootstrapCoordinator:Password"];
var bootstrapCoordinatorFullName = builder.Configuration["BootstrapCoordinator:FullName"];
if (app.Environment.IsDevelopment())
{
    bootstrapCoordinatorPassword = string.IsNullOrWhiteSpace(bootstrapCoordinatorPassword)
        ? "Coord@1234!"
        : bootstrapCoordinatorPassword;
    bootstrapCoordinatorFullName = string.IsNullOrWhiteSpace(bootstrapCoordinatorFullName)
        ? "Development Coordinator"
        : bootstrapCoordinatorFullName.Trim();
}

var bootstrapLogger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("BootstrapCoordinator");
if (string.IsNullOrWhiteSpace(bootstrapCoordinatorEmail) ||
    string.IsNullOrWhiteSpace(bootstrapCoordinatorPassword))
{
    if (!app.Environment.IsDevelopment())
    {
        bootstrapLogger.LogInformation(
            "Coordinator bootstrap skipped because BootstrapCoordinator:Email and BootstrapCoordinator:Password are not both configured.");
    }
}
else
{
    bootstrapCoordinatorEmail = bootstrapCoordinatorEmail.Trim();
    bootstrapCoordinatorFullName = string.IsNullOrWhiteSpace(bootstrapCoordinatorFullName)
        ? bootstrapCoordinatorEmail.Split('@')[0]
        : bootstrapCoordinatorFullName.Trim();
    using var scope = app.Services.CreateScope();
    var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    var userManager = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
    var normalizedBootstrapEmail = bootstrapCoordinatorEmail.ToUpperInvariant();
    var coordinator = await context.Users.SingleOrDefaultAsync(
        user => user.NormalizedEmail == normalizedBootstrapEmail ||
            (user.Email != null && user.Email.ToUpper() == normalizedBootstrapEmail));
    if (coordinator is null)
    {
        coordinator = new User
        {
            Email = bootstrapCoordinatorEmail,
            NormalizedEmail = bootstrapCoordinatorEmail.ToUpperInvariant(),
            UserName = bootstrapCoordinatorEmail,
            NormalizedUserName = bootstrapCoordinatorEmail.ToUpperInvariant(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(bootstrapCoordinatorPassword),
            SecurityStamp = Guid.NewGuid().ToString(),
            Role = UserRole.Coordinator,
            IsActive = true,
            EmailConfirmed = true
        };

        context.Users.Add(coordinator);
        await context.SaveChangesAsync();
        var roleResult = await userManager.AddToRoleAsync(coordinator, nameof(UserRole.Coordinator));
        if (!roleResult.Succeeded)
        {
            throw new InvalidOperationException(
                $"Unable to assign the bootstrap Coordinator role: {string.Join("; ", roleResult.Errors.Select(error => error.Description))}");
        }

        bootstrapLogger.LogInformation(
            "Bootstrapped Coordinator {CoordinatorFullName} ({CoordinatorEmail}).",
            bootstrapCoordinatorFullName,
            bootstrapCoordinatorEmail);
    }
    else if (app.Environment.IsDevelopment())
    {
        if (coordinator.Role != UserRole.Coordinator || !coordinator.EmailConfirmed)
        {
            coordinator.Role = UserRole.Coordinator;
            coordinator.EmailConfirmed = true;
            await context.SaveChangesAsync();
        }

        if (!await userManager.IsInRoleAsync(coordinator, nameof(UserRole.Coordinator)))
        {
            var roleResult = await userManager.AddToRoleAsync(coordinator, nameof(UserRole.Coordinator));
            if (!roleResult.Succeeded)
            {
                throw new InvalidOperationException(
                    $"Unable to assign the development Coordinator role: {string.Join("; ", roleResult.Errors.Select(error => error.Description))}");
            }
        }
    }
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

if (Environment.GetEnvironmentVariable("DOTNET_RUNNING_IN_CONTAINER") != "true")
{
    app.UseHttpsRedirection();
}
app.UseStaticFiles();
app.UseCors(policy =>
{
    policy.WithOrigins("http://localhost:5173")
          .AllowAnyHeader()
          .AllowAnyMethod()
          .AllowCredentials();
});
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<CrisisHub>("/crisishub");

app.Run();

public partial class Program { }