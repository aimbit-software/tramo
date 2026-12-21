"use client";

import { createContext, useContext } from "react";

/**
 * Something a calendar day can start, provided by whoever renders the
 * calendar: the calendar asks for it by day and doesn't need to know what it
 * is. Null when there's nothing to start.
 */
export const DayActionContext = createContext<((day: string) => void) | null>(null);

export function useDayAction() {
  return useContext(DayActionContext);
}
