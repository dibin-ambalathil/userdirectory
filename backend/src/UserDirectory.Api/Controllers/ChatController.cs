using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using UserDirectory.Infrastructure.Persistence;

namespace UserDirectory.Api.Controllers;

[ApiController]
[Authorize(Policy = "ChatAccount")]
[Route("api/chat")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ChatController(UserDirectoryDbContext database, ChatUpdates updates) : ControllerBase
{
    private string AccountId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpPost("create")]
    public async Task<IActionResult> Create(CreateRoom request, CancellationToken cancellation)
    {
        if (request.RoomId == Guid.Empty || !ValidEnvelope(request.Verification, 64))
        {
            return BadRequest();
        }

        await using var transaction = await database.Database.BeginTransactionAsync(cancellation);
        var inserted = await database.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ChatRooms" ("Id", "VerificationNonce", "VerificationCiphertext")
            VALUES ({request.RoomId}, {request.Verification.Nonce}, {request.Verification.Ciphertext})
            ON CONFLICT ("Id") DO NOTHING
            """, cancellation);
        if (inserted == 0)
        {
            // A client can retry after a response is lost.
            return await IsMember(request.RoomId, cancellation) ? Ok() : Conflict();
        }

        database.ChatMemberships.Add(new ChatMembership { RoomId = request.RoomId, AccountId = AccountId });
        await database.SaveChangesAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        return Ok();
    }

    [HttpPost("join")]
    public async Task<ActionResult<Envelope>> Join(RoomRequest request, CancellationToken cancellation)
    {
        var room = await database.ChatRooms.FindAsync([request.RoomId], cancellation);
        if (room is null)
        {
            return NotFound();
        }

        // The randomly generated tenant ID is the bearer invitation for signed-in accounts.
        await database.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ChatMemberships" ("RoomId", "AccountId") VALUES ({request.RoomId}, {AccountId})
            ON CONFLICT ("RoomId", "AccountId") DO NOTHING
            """, cancellation);
        return new Envelope(room.VerificationNonce, room.VerificationCiphertext);
    }

    [HttpPost("messages")]
    public async Task<ActionResult<MessageItem[]>> Messages(ReadMessages request, CancellationToken cancellation)
    {
        if (!await IsMember(request.RoomId, cancellation))
        {
            return Forbid();
        }

        // Capture the signal before querying so a write between the query and wait is observed.
        var changed = updates.NextChange;
        var messages = await ReadPage(request, cancellation);
        if (messages.Length == 0 && request.Wait)
        {
            await Task.WhenAny(changed, Task.Delay(TimeSpan.FromSeconds(15), cancellation));
            cancellation.ThrowIfCancellationRequested();
            messages = await ReadPage(request, cancellation);
        }

        return messages;
    }

    [HttpPost("send")]
    [RequestSizeLimit(24576)]
    public async Task<IActionResult> Send(SendMessage request, CancellationToken cancellation)
    {
        if (!await IsMember(request.RoomId, cancellation))
        {
            return Forbid();
        }

        if (request.ClientId == Guid.Empty || !ValidEnvelope(request.Payload, 20000))
        {
            return BadRequest();
        }

        // Serialize PostgreSQL inserts per room so message IDs follow commit order.
        // Otherwise a history cursor could skip a lower ID that commits later.
        await using var transaction = await database.Database.BeginTransactionAsync(cancellation);
        if (database.Database.IsNpgsql())
        {
            await database.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT "Id" FROM "ChatRooms" WHERE "Id" = {request.RoomId} FOR UPDATE
                """, cancellation);
        }

        var sentAt = DateTime.UtcNow;
        await database.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ChatMessages" ("RoomId", "ClientId", "Nonce", "Ciphertext", "SentAtUtc")
            VALUES ({request.RoomId}, {request.ClientId}, {request.Payload.Nonce}, {request.Payload.Ciphertext}, {sentAt})
            ON CONFLICT ("RoomId", "ClientId") DO NOTHING
            """, cancellation);
        await transaction.CommitAsync(cancellation);
        updates.Notify();
        return Ok();
    }

    private Task<bool> IsMember(Guid roomId, CancellationToken cancellation) =>
        database.ChatMemberships.AnyAsync(member => member.RoomId == roomId && member.AccountId == AccountId, cancellation);

    private Task<MessageItem[]> ReadPage(ReadMessages request, CancellationToken cancellation) =>
        database.ChatMessages
            .Where(message => message.RoomId == request.RoomId && message.Id > request.After)
            .OrderBy(message => message.Id)
            .Take(50)
            .Select(message => new MessageItem(message.Id, message.ClientId,
                new Envelope(message.Nonce, message.Ciphertext), DateTime.SpecifyKind(message.SentAtUtc, DateTimeKind.Utc)))
            .ToArrayAsync(cancellation);

    private static bool ValidEnvelope(Envelope envelope, int maximumCiphertextLength) =>
        envelope?.Nonce is { Length: 16 } && envelope.Ciphertext is { Length: >= 24 }
        && envelope.Ciphertext.Length <= maximumCiphertextLength
        && Convert.TryFromBase64String(envelope.Nonce, stackalloc byte[12], out var nonceLength)
        && nonceLength == 12
        && Convert.TryFromBase64String(envelope.Ciphertext, new byte[maximumCiphertextLength], out var length)
        && length >= 16;

    public sealed record RoomRequest(Guid RoomId);
    public sealed record Envelope(string Nonce, string Ciphertext);
    public sealed record CreateRoom(Guid RoomId, Envelope Verification);
    public sealed record ReadMessages(Guid RoomId, long After, bool Wait);
    public sealed record SendMessage(Guid RoomId, Guid ClientId, Envelope Payload);
    public sealed record MessageItem(long Id, Guid ClientId, Envelope Payload, DateTime SentAtUtc);
}

public sealed class ChatUpdates
{
    private TaskCompletionSource signal = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public Task NextChange => Volatile.Read(ref signal).Task;

    public void Notify() =>
        Interlocked.Exchange(ref signal, new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously))
            .TrySetResult();
}
