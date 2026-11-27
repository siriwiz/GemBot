"use client";
import { createContext, useContext } from "react";

export const WorkspacePageContext = createContext(null);

export function WorkspacePageActions({ settings = false }) {
  const workspace = useContext(WorkspacePageContext);
  if (!workspace || workspace.settings !== settings) return null;
  return <div className="workspace-page-tools" role="group" aria-label="Workspace actions">{workspace.controls}</div>;
}
