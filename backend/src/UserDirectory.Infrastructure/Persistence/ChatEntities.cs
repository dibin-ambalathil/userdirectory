namespace UserDirectory.Infrastructure.Persistence;

public sealed class ChatRoom
{
    public Guid Id { get; set; }
    public string VerificationNonce { get; set; } = null!;
    public string VerificationCiphertext { get; set; } = null!;
}

public sealed class ChatMembership
{
    public Guid RoomId { get; set; }
    public string AccountId { get; set; } = null!;
}

public sealed class ChatMessage
{
    public long Id { get; set; }
    public Guid RoomId { get; set; }
    public Guid ClientId { get; set; }
    public string Nonce { get; set; } = null!;
    public string Ciphertext { get; set; } = null!;
    public DateTime SentAtUtc { get; set; }
}
