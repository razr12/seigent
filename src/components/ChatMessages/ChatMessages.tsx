import React, { useEffect, useRef } from 'react';
import { Message as ChatMessage } from '../../types/chat';

interface Props {
  messages: ChatMessage[];
  isLoading?: boolean;
}

function renderWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (part.match(urlRegex)) {
      return (
        <a key={idx} href={part} target="_blank" rel="noreferrer" className="message-link">
          {part}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const ChatMessages: React.FC<Props> = ({ messages, isLoading }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Auto-scroll to the latest message
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  return (
    <div ref={containerRef} className="messages-container no-scrollbar">
      {messages.map((message) => (
        <div key={message.id} className={`message ${message.isOwn ? 'own-message' : 'other-message'}`}>
          <div className={`message-bubble ${message.isOwn ? 'own-bubble' : 'other-bubble'}`}>
            <div className="message-text">{renderWithLinks(message.text)}</div>
            <div className={`message-time ${message.isOwn ? 'own-time' : 'other-time'}`}>
              {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
        </div>
      ))}

      {isLoading && (
        <div className="message other-message">
          <div className="message-bubble other-bubble">
            <div className="typing-indicator">
              <div className="typing-dot animate-pulse"></div>
              <div className="typing-dot animate-pulse" style={{ animationDelay: '0.2s' }}></div>
              <div className="typing-dot animate-pulse" style={{ animationDelay: '0.4s' }}></div>
            </div>
          </div>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
};

export default ChatMessages;


