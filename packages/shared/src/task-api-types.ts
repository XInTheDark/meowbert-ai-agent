// API shapes of a task's threads and queued follow-up messages.

export interface TaskThreadSummary {
  task_id: string;
  parent_message_id: string;
  title: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  selected_text: string | null;
  selected_text_location: string | null;
  latest_assistant_preview: string | null;
}

export interface TaskQueuedMessage {
  id: string;
  text: string;
  created_at: string;
  send_at?: string | null;
}
