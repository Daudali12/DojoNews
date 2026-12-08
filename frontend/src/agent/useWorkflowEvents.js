import { useEffect, useState } from "react";
import { API_BASE_URL } from "../api";

const TERMINAL_EVENTS = new Set([
  "workflow.completed",
  "workflow.failed",
  "workflow.cancelled",
]);
const EMPTY_EVENTS = [];

export default function useWorkflowEvents(workflow, onEvent) {
  const [events, setEvents] = useState([]);
  const [connection, setConnection] = useState("idle");
  const [error, setError] = useState("");
  const workflowId = workflow?.id;
  const workflowStatus = workflow?.status;
  const eventsUrl = workflow?.eventsUrl;
  const lastSequence = workflow?.lastSequence || 0;
  const initialEvents = workflow?.events || EMPTY_EVENTS;

  useEffect(() => {
    setEvents(initialEvents);
    setError("");
    if (!workflowId || !["queued", "planning", "awaiting_approval", "executing"].includes(workflowStatus)) {
      setConnection("idle");
      return undefined;
    }

    let active = true;
    const source = new EventSource(`${API_BASE_URL}${eventsUrl}?after=${lastSequence}`, {
      withCredentials: true,
    });
    setConnection("connecting");
    source.onopen = () => {
      if (active) {
        setConnection("connected");
        setError("");
      }
    };
    source.addEventListener("workflow.event", (event) => {
      if (!active) return;
      try {
        const parsed = JSON.parse(event.data);
        setEvents((current) => [...current, parsed].slice(-30));
        if (typeof onEvent === "function") onEvent(parsed);
        if (TERMINAL_EVENTS.has(parsed.type)) {
          setConnection("idle");
          source.close();
        }
      } catch {
        setError("A workflow update could not be read. Refresh the workflow to see its current state.");
      }
    });
    source.onerror = () => {
      if (!active) return;
      if (source.readyState === EventSource.CLOSED) {
        setConnection("idle");
        setError("Live updates disconnected. You can refresh this workflow to check its status.");
      } else {
        setConnection("reconnecting");
      }
    };
    return () => {
      active = false;
      source.close();
    };
  }, [workflowId, workflowStatus, eventsUrl, lastSequence, initialEvents, onEvent]);

  return { events, connection, error };
}
