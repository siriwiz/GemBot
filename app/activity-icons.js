import {
  Activity, BookOpenText, Boxes, Calculator, ChartNoAxesCombined, Database,
  FileCheck2, FileCode2, FileDiff, FileOutput, FilePenLine, FilePlus2, Files, FileText,
  FolderOpen, FolderPlus, FolderSearch, GitBranch, GitPullRequest, Globe, History,
  ListChecks, ListTodo, MessageSquareText, MessagesSquare, MonitorCheck, NotebookPen,
  Puzzle, Search, Table2, Terminal, Timer, Users, Wrench,
} from "lucide-react";
import { activityEventKind } from "../lib/activity-labels.mjs";

const actionIcons = new Map([
  ["read_tool_guide", BookOpenText], ["tool_guide", BookOpenText], ["load_skill", BookOpenText], ["read_skill_reference", BookOpenText],
  ["update_plan", ListTodo], ["ask_user", MessageSquareText],
  ["list_artifacts", Files], ["list_room_artifacts", Files], ["read_artifact", FileText],
  ["read_conversation", MessageSquareText], ["search_chat_history", MessagesSquare],
  ["search_memory", Database], ["propose_memory", NotebookPen],
  ["find_tools", Wrench], ["use_tool", Puzzle],
  ["inspect_preview", MonitorCheck], ["test_browser_preview", MonitorCheck],
  ["list_files", FolderOpen], ["glob_files", FolderSearch], ["make_directory", FolderPlus],
  ["read_files", Files], ["create_file", FilePlus2], ["create_project_file", FilePlus2],
  ["create_project_files", FilePlus2], ["create_canvas", FilePlus2],
  ["publish_artifact", FileOutput], ["view_created_file", FileOutput],
  ["git_diff", FileDiff], ["git_history", History], ["git_status", GitBranch],
  ["open_draft_pr", GitPullRequest], ["read_pr_checks", FileCheck2],
  ["run_node_check", FileCheck2], ["run_project_check", FileCheck2],
  ["run_tool_script", FileCode2], ["calculate", Calculator],
  ["create_chart_report", ChartNoAxesCombined], ["create_table", Table2],
  ["ask_agent", Users], ["tell_agent", Users], ["get_task", ListChecks], ["list_tasks", ListTodo],
  ["task_waiting", Timer], ["waiting_for_teammate", Timer],
  ["task_working", Activity], ["working_on_task", Activity],
]);

export function activityIcon(event) {
  const kind = activityEventKind(event);
  const icon = actionIcons.get(kind);
  if (icon) return icon;
  if (/^export_|download/.test(kind)) return FileOutput;
  if (/command|terminal|shell/.test(kind)) return Terminal;
  if (/search_web|web_page|research|browse/.test(kind)) return Globe;
  if (/glob|directory/.test(kind)) return FolderSearch;
  if (/search|grep|symbol/.test(kind)) return Search;
  if (/patch|edit|write|move_file/.test(kind)) return FilePenLine;
  if (/script|ptc/.test(kind)) return FileCode2;
  if (/read|file|document/.test(kind)) return FileText;
  if (/memory/.test(kind)) return Database;
  if (/agent|handoff/.test(kind)) return Users;
  if (/check|test/.test(kind)) return FileCheck2;
  return Boxes;
}
