"use client";

import { useState } from "react";
import type { CocoAction } from "./mascot";

export function useCocoMotion(first: CocoAction = "saludo") {
  const [motion, setMotion] = useState({ action: first, run: 0 });
  function play(action: CocoAction) {
    setMotion((m) => ({ action, run: m.run + 1 }));
  }
  return [motion, play] as const;
}
