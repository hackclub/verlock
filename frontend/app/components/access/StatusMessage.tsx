export interface Message {
  text: string;
  error?: boolean;
}

export function StatusMessage({ message }: { message: Message | null }) {
  return (
    <p className={message?.error ? "message error" : "message"} role="status">
      {message?.text}
    </p>
  );
}
