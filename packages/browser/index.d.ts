export interface Meeting {
  id: string;
  title: string;
  /** The meeting start as Unix epoch milliseconds, for example Date.parse(isoTimestamp). */
  start: number;
  /** Optional #RRGGBB title color. The countdown keeps its urgency colors. */
  color?: string;
}

export type MeetingBarStatus =
  | "stopped"
  | "connecting"
  | "waiting-for-usb"
  | "connected"
  | "display-in-use"
  | "device-error"
  | "permission-denied";

export interface MeetingBarButtonPress {
  /** The large Start/Pause button on top of the BUSY Bar. */
  readonly button: "start";
  /** Unix epoch milliseconds on the browser's clock when the event arrives. */
  readonly receivedAt: number;
}

export interface MeetingBar {
  /** Enables USB probing immediately. Call from a user gesture on first use. */
  start(): void;
  /** Stops probing, drains the pending request and releases this app's frame if reachable. */
  stop(): Promise<void>;
  /** Permanently stops the controller and removes all listeners. */
  dispose(): Promise<void>;
  /** Replaces the complete schedule with a copy of these events. */
  setMeetings(meetings: readonly Meeting[]): void;
  getStatus(): MeetingBarStatus;
  /** The callback runs on status changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Listen for the Start/Pause button while the controller is enabled. Returns an unsubscribe function. */
  onButtonPress(listener: (press: MeetingBarButtonPress) => void): () => void;
}

export interface MeetingBarPreview {
  tone: "empty" | "upcoming" | "soon" | "now";
  countdown: string;
  label: string;
  meeting?: Meeting;
  width: 72;
  height: 16;
  /** Read each character of each row through palette to get its CSS color. */
  frame: readonly string[];
  palette: Readonly<Record<string, string>>;
}

export function createMeetingBar(options?: { applicationName?: string }): MeetingBar;
export function getMeetingBarPreview(meetings: readonly Meeting[], now?: number): MeetingBarPreview;
/** Unix epoch milliseconds of the next whole second of the local system clock. */
export function nextClockSecond(now?: number): number;
