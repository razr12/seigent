export interface Message {
  id: string;
  text: string;
  sender: string;
  timestamp: Date;
  isOwn: boolean;
}

export interface Chat {
  id: string;
  title: string;
  messages: Message[];
  createdAt: string; // ISO
  updatedAt: string; // ISO
}



