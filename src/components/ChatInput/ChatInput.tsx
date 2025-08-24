import React, { useState, KeyboardEvent } from 'react';

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

const ChatInput: React.FC<ChatInputProps> = ({ 
  onSendMessage, 
  disabled = false,
  placeholder = "Type your message..." 
}) => {
  const [message, setMessage] = useState('');

  const handleSend = () => {
    if (message.trim() && !disabled) {
      onSendMessage(message.trim());
      setMessage('');
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData('text');
    // Remove line breaks and replace with spaces
    const cleanedText = pastedText.replace(/\r?\n/g, ' ');
    // Insert the cleaned text at cursor position
    const textarea = e.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newValue = message.substring(0, start) + cleanedText + message.substring(end);
    setMessage(newValue);
    
    // Set cursor position after the pasted text
    setTimeout(() => {
      textarea.setSelectionRange(start + cleanedText.length, start + cleanedText.length);
      textarea.focus();
    }, 0);
  };

  const isSendDisabled = !message.trim() || disabled;

  return (
    <div className="input-wrapper">
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        placeholder={placeholder}
        disabled={disabled}
        className="message-input"
        rows={1}
      />
      <button
        onClick={handleSend}
        disabled={isSendDisabled}
        className="send-button"
        aria-label="Send message"
      >
        <svg className="send-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m22 2-7 20-4-9-9-4 20-7z" />
        </svg>
      </button>
    </div>
  );
};

export default ChatInput; 