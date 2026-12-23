"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema, type Options } from "rehype-sanitize";
import {
  formatTaskDate,
  localDateString,
  notifyTasksChanged,
} from "@/lib/task-utils";
import { useSession } from "@/lib/auth-client";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CalendarCheck,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Copy,
  FileText,
  Folder,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Link2,
  ListChecks,
  LoaderCircle,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Sun,
  Moon,
  Tag,
  Target,
  Timer,
  Trash2,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { MAX_ATTACHED_DOCUMENTS } from "@/lib/document-context";
import {
  decodeDeck,
  detectFlashcardIntent,
  deckToText,
  looksLikeDeck,
  type FlashcardDeck,
  type FlashcardRequest,
} from "@/lib/flashcards";
import {
  decodePlan,
  detectStudyPlanIntent,
  looksLikePlan,
  PLAN_DURATIONS,
  PLAN_LEVELS,
  PLAN_MINUTES,
  PLAN_REST,
  planToText,
  type PlanLevel,
  type PlanRest,
  type StudyPlan,
  type StudyPlanRequest,
} from "@/lib/study-plan";
import { cn } from "@/lib/utils";
import { FlashcardDeckView, FlashcardSetup } from "@/components/ui/flashcards";
import { ChoiceSetup, type ChoiceStep } from "@/components/ui/choice-setup";
import { StudyPlanView } from "@/components/ui/study-plan";

type Message = {
  role: "user" | "assistant";
  content: string;
  note?: string;
  sources?: ChatSource[];
  tasks?: CreatedTask[];
  /** When the message was sent or received (ms since epoch, or an ISO string from the server). */
  at?: number | string;
};
type LibraryFile = {
  id: string;
  originalName: string;
  pageCount: number | null;
  status: string;
  textExtractionStatus: string;
};
type ChatSource = { id: string; name: string; truncated: boolean };
/** One line of the streamed reply sent by /api/ai/chat. */
type CreatedTask = { id: string; title: string; dueDate: string | null };
type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; sources?: ChatSource[] }
  | { type: "error"; error?: string }
  | { type: "tasks"; tasks: CreatedTask[] };

/** The setup questions shown under the student's message ("make flashcards", "study plan"). */
type Wizard =
  | {
      kind: "flashcards";
      topic: string;
      presetCount: number | null;
      /** The student's original words, put back in the box if they cancel. */
      sourceText: string;
    }
  | {
      kind: "plan";
      goal: string;
      presetDays: number | null;
      presetMinutes: number | null;
      sourceText: string;
    };

/** What the server should build instead of a normal chat reply. */
type Generated = { flashcards?: FlashcardRequest; studyPlan?: StudyPlanRequest };

const planCache = new Map<string, StudyPlan | null>();
function planOf(content: string) {
  if (!content.startsWith("```zohra-studyplan")) return null;
  if (planCache.has(content)) return planCache.get(content) ?? null;
  const plan = decodePlan(content);
  if (plan) {
    if (planCache.size > 20) planCache.clear();
    planCache.set(content, plan);
  }
  return plan;
}

/** True for flashcard decks and study plans (they draw their own cards, not a text bubble). */
const isCardReply = (content: string) =>
  looksLikeDeck(content) || looksLikePlan(content);

function planSteps(
  presetDays: number | null,
  presetMinutes: number | null,
): ChoiceStep[] {
  return [
    ...(presetDays === null
      ? [
          {
            id: "days",
            question: "How long do you have?",
            big: true,
            options: PLAN_DURATIONS.map((o) => ({ value: o.days, label: o.label, hint: o.hint })),
          },
        ]
      : []),
    ...(presetMinutes === null
      ? [
          {
            id: "minutes",
            question: "How much can you study each day?",
            big: true,
            options: PLAN_MINUTES.map((o) => ({ value: o.minutes, label: o.label, hint: o.hint })),
          },
        ]
      : []),
    {
      id: "level",
      question: "Where are you starting from?",
      options: PLAN_LEVELS.map((o) => ({ value: o.id, label: o.label, hint: o.hint })),
    },
    {
      id: "rest",
      question: "Which days do you want to study?",
      options: PLAN_REST.map((o) => ({ value: o.id, label: o.label, hint: o.hint })),
    },
  ];
}

const deckCache = new Map<string, FlashcardDeck | null>();
/** Decoding a deck parses JSON, so remember results while the page re-renders. */
function deckOf(content: string) {
  if (!content.startsWith("```zohra-flashcards")) return null;
  if (deckCache.has(content)) return deckCache.get(content) ?? null;
  const deck = decodeDeck(content);
  if (deck) {
    if (deckCache.size > 40) deckCache.clear();
    deckCache.set(content, deck);
  }
  return deck;
}

type Conversation = {
  id: string;
  title: string;
  updatedAt: string;
  _count?: { messages: number };
};
type Dialog = { kind: "dirty" } | { kind: "delete"; id: string } | null;
type PanelTab = "context" | "tools";

type ToolAction = {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  prompt: string;
  needsFile?: boolean;
};

const PIN_KEY = "zohra-ai-pinned-chats";
const RECENT_LIMIT = 6;

/** The four main actions: shown as cards on the start screen and in the Tools tab. */
const mainTools: ToolAction[] = [
  {
    icon: Zap,
    title: "Create a task",
    subtitle: "Turn a request into a study task.",
    prompt: "Create a task: ",
  },
  {
    icon: FileText,
    title: "Summarize a file",
    subtitle: "Get key points from your notes or PDFs.",
    prompt: "Summarize this file",
    needsFile: true,
  },
  {
    icon: GraduationCap,
    title: "Explain a concept",
    subtitle: "Understand any topic in simple terms.",
    prompt: "Explain this concept in simple terms: ",
  },
  {
    icon: CalendarCheck,
    title: "Generate study plan",
    subtitle: "Create a personalized plan for your goals.",
    prompt: "Create a personalized study plan for my goals: ",
  },
];

const moreTools: ToolAction[] = [
  {
    icon: ListChecks,
    title: "Practice questions",
    subtitle: "",
    prompt: "Make 10 practice questions on: ",
  },
  {
    icon: StickyNote,
    title: "Flashcards",
    subtitle: "",
    prompt: "Make flashcards for: ",
  },
  {
    icon: Tag,
    title: "Extract key terms",
    subtitle: "",
    prompt: "Extract the key terms and definitions from: ",
  },
];

/** The start screen shows these four in a 2x2 grid with a short, single-line hint. */
const heroTools: ToolAction[] = [
  { ...mainTools[2], subtitle: "Understand any topic in simple terms" },
  { ...mainTools[1], subtitle: "Get key points from your notes or PDFs" },
  { ...mainTools[0], subtitle: "Turn a request into a study task" },
  { ...mainTools[3], subtitle: "Create a personalized plan for your goals" },
];

const contextLinks = [
  {
    icon: Layers,
    title: "Courses",
    subtitle: "Add your subjects and course details",
    href: "/resources/courses",
  },
  {
    icon: Target,
    title: "Study goals",
    subtitle: "Set what you want to achieve",
    href: "/study-progress",
  },
  {
    icon: SlidersHorizontal,
    title: "Preferences",
    subtitle: "Customize how Zohra AI helps you",
    href: "/settings",
  },
];

const resourceLinks = [
  {
    icon: FileText,
    title: "Notes",
    subtitle: "Manage your study notes",
    href: "/resources",
  },
  {
    icon: Folder,
    title: "Files",
    subtitle: "Upload and organize your files",
    href: "/upload",
  },
  {
    icon: Link2,
    title: "Links",
    subtitle: "Add useful references",
    href: "/resources",
  },
];

const zgFocus =
  "outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70";

/** The server only needs role and content; extra fields such as notes stay in the browser. */
const toPayload = ({ role, content }: Message) => ({ role, content });

function formatTime(value?: number | string) {
  if (value === undefined) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatUpdated(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  if (date.toDateString() === new Date().toDateString())
    return `today at ${time}`;
  return `${date.toLocaleDateString([], { month: "short", day: "numeric" })} at ${time}`;
}

function initialsOf(name?: string | null, email?: string | null) {
  const source = (name?.trim() || email?.split("@")[0] || "").trim();
  if (!source) return "ME";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

const markdownSanitizeSchema: Options = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ["className", "language-math", "math-inline", "math-display"],
    ],
  },
};

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node)
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  return "";
}

/** Picks a small icon for an answer's section heading from the words in it. */
function HeadingIcon({ text, size }: { text: string; size: number }) {
  const t = text.toLowerCase();
  const props = { size, "aria-hidden": true as const };
  if (/(complexity|time|speed|performance|duration|cost)/.test(t))
    return <Timer {...props} />;
  if (/(example|demo|sample|case|trace)/.test(t))
    return <ChartColumn {...props} />;
  if (/(how|work|step|approach|process|idea|algorithm)/.test(t))
    return <Target {...props} />;
  if (/(tip|note|remember|mistake|warning|pitfall|why)/.test(t))
    return <Lightbulb {...props} />;
  if (/(summary|recap|takeaway|conclusion|key|practice)/.test(t))
    return <ListChecks {...props} />;
  return <Sparkles {...props} />;
}

function Heading({
  children,
  level,
}: {
  children?: ReactNode;
  level: 1 | 2 | 3;
}) {
  const Tag = `h${level}` as "h1" | "h2" | "h3";
  return (
    <Tag className="zg-h">
      <HeadingIcon text={textOf(children)} size={level === 3 ? 18 : 20} />
      <span>{children}</span>
    </Tag>
  );
}

const mdComponents: Components = {
  h1: ({ children }) => <Heading level={1}>{children}</Heading>,
  h2: ({ children }) => <Heading level={2}>{children}</Heading>,
  h3: ({ children }) => <Heading level={3}>{children}</Heading>,
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-emerald-600 underline decoration-emerald-500/40 underline-offset-4 hover:text-emerald-500 dark:text-emerald-300 dark:hover:text-emerald-200"
    >
      {children}
    </a>
  ),
  pre: ({ children }) => (
    <pre className="zg-pre my-4 max-w-full overflow-x-auto rounded-xl p-4 text-[11.7px] leading-6">
      {children}
    </pre>
  ),
  code: ({ children, className }) =>
    className ? (
      <code className="font-mono text-[11.25px]">{children}</code>
    ) : (
      <code className="zg-code">{children}</code>
    ),
  table: ({ children }) => (
    <div className="zg-table-wrap my-4 max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        {children}
      </table>
    </div>
  ),
  th: ({ children }) => <th className="zg-th">{children}</th>,
  td: ({ children }) => <td className="zg-td">{children}</td>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-emerald-500/60 pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
};

function FormattedReply({ content }: { content: string }) {
  return (
    <div className="chat-markdown min-w-0 text-[12.6px] leading-[1.6] text-foreground/90">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, markdownSanitizeSchema],
          rehypeKatex,
        ]}
        components={mdComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

function AiAvatar({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span
      className={cn(
        "zg-avatar-ai grid shrink-0 place-items-center overflow-hidden rounded-full p-1.5",
        size === "lg" ? "size-9" : "size-8",
      )}
    >
      <Image
        src="/Logo.svg"
        alt=""
        width={24}
        height={26}
        className="h-full w-full object-contain"
      />
    </span>
  );
}

function PanelCard({
  icon: Icon,
  title,
  subtitle,
  href,
  onClick,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  href?: string;
  onClick?: () => void;
  compact?: boolean;
}) {
  const body = (
    <>
      <span className="zg-tile size-10">
        <Icon size={compact ? 19 : 22} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.05px] font-semibold leading-tight text-foreground">
          {title}
        </span>
        {subtitle ? (
          <span className="mt-1 block text-[11.25px] leading-snug text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
      <ChevronRight
        size={17}
        aria-hidden="true"
        className="shrink-0 text-muted-foreground"
      />
    </>
  );
  const cls = cn(
    "zg-card flex w-full items-center gap-3 px-3.5 py-[14px] text-left",
    zgFocus,
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

export default function AIChat({
  initialResourceId,
  initialPrompt,
}: {
  initialResourceId?: string;
  initialPrompt?: string;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const { data: session } = useSession();
  const userName = session?.user?.name ?? null;
  const userEmail = session?.user?.email ?? null;
  const userInitials = initialsOf(userName, userEmail);

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(initialPrompt ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelHidden, setPanelHidden] = useState(false);
  const [tabOverride, setTabOverride] = useState<PanelTab | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [pendingOpenId, setPendingOpenId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameWhere, setRenameWhere] = useState<"header" | "sidebar">(
    "sidebar",
  );
  const [renameValue, setRenameValue] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState("");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [attachedIds, setAttachedIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [wizard, setWizard] = useState<Wizard | null>(null);
  const [makingLabel, setMakingLabel] = useState<string | null>(null);
  const flashcardRef = useRef<Generated | null>(null);
  const [engine, setEngine] = useState("Gemini");
  const [isMac, setIsMac] = useState(false);
  const [query, setQuery] = useState("");
  const initialApplied = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const stickRef = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const dirty =
    messages.length > 0 &&
    (!conversationId || (messages.at(-1)?.role === "user" && Boolean(error)));
  const activeConversation = conversations.find(
    (item) => item.id === conversationId,
  );
  const activeTitle = activeConversation?.title ?? "New conversation";
  const hasChat = messages.length > 0 || Boolean(conversationId);
  const tab: PanelTab = tabOverride ?? (messages.length > 0 ? "tools" : "context");
  const shortcutKey = isMac ? "⌘" : "Ctrl";

  const loadList = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/conversations", {
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = await response.json();
      setConversations(
        Array.isArray(data.conversations) ? data.conversations : [],
      );
    } catch {
      /* The list will load again on the next visit or save. */
    }
  }, []);

  const loadFiles = useCallback(async () => {
    try {
      const response = await fetch("/api/resources", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      const usable = (
        Array.isArray(data.resources) ? (data.resources as LibraryFile[]) : []
      ).filter(
        (item) =>
          item.status === "READY" && item.textExtractionStatus === "EXTRACTED",
      );
      setFiles(usable);
      setAttachedIds((ids) =>
        ids.filter((id) => usable.some((file) => file.id === id)),
      );
      if (initialResourceId && !initialApplied.current) {
        initialApplied.current = true;
        if (usable.some((file) => file.id === initialResourceId))
          setAttachedIds([initialResourceId]);
        else
          setNotice(
            "That file is not ready to chat about yet. Its text may still be extracting.",
          );
      }
    } catch {
      /* The file picker simply stays empty. */
    }
  }, [initialResourceId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadList();
      void loadFiles();
      setIsMac(/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent));
      try {
        const saved = JSON.parse(window.localStorage.getItem(PIN_KEY) ?? "[]");
        if (Array.isArray(saved))
          setPinned(saved.filter((id): id is string => typeof id === "string"));
      } catch {
        /* Pins simply start empty if storage is unavailable. */
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadList, loadFiles]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        event.target instanceof Node &&
        !formRef.current?.contains(event.target)
      )
        setPickerOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        event.target instanceof Node &&
        !moreRef.current?.contains(event.target)
      )
        setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    // Follow the reply as it grows, unless the reader has scrolled up to read.
    if (stickRef.current)
      bottomRef.current?.scrollIntoView({
        behavior: loading ? "auto" : "smooth",
        block: "end",
      });
  }, [messages, loading, wizard]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Arriving from the dashboard with a question: put the cursor at the end of it.
  useEffect(() => {
    if (!initialPrompt) return;
    const timer = window.setTimeout(() => {
      const box = composerRef.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialPrompt]);

  // Keep the message box exactly as tall as its text, up to a limit.
  useEffect(() => {
    const box = composerRef.current;
    if (!box) return;
    box.style.height = "48px";
    box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty || loading) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (
        !dirty ||
        loading ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(target instanceof HTMLAnchorElement) ||
        target.target === "_blank" ||
        target.hasAttribute("download")
      )
        return;
      const destination = new URL(target.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.pathname === window.location.pathname
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(
        destination.pathname + destination.search + destination.hash,
      );
      setPendingOpenId(null);
      setDialog({ kind: "dirty" });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, loading]);

  // Keyboard shortcuts shown in the sidebar: search and new chat.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setSidebarHidden(false);
        if (!window.matchMedia("(min-width: 1024px)").matches)
          setHistoryOpen(true);
        window.setTimeout(() => searchRef.current?.focus(), 60);
      } else if (key === "n") {
        event.preventDefault();
        requestNew();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  function cancelWizard() {
    if (!wizard) return;
    setMessages((current) => current.slice(0, -1));
    setInput(wizard.sourceText);
    setWizard(null);
    composerRef.current?.focus();
  }

  async function sendMessage(
    content = input.trim(),
    retry = false,
    generated?: Generated,
  ) {
    if (!content || loading) return;

    // "Make a study plan for X": ask the setup questions first, then build the plan.
    if (!retry && !generated) {
      const intent = detectStudyPlanIntent(content);
      const goal = intent?.goal || (intent && attachedIds.length ? "your attached files" : "");
      if (intent && goal) {
        const kept =
          wizard || (messages.at(-1)?.role === "user" && error)
            ? messages.slice(0, -1)
            : messages;
        setMessages([...kept, { role: "user", content, at: Date.now() }]);
        setInput("");
        setError("");
        setNotice("");
        stickRef.current = true;
        flashcardRef.current = null;
        setWizard({
          kind: "plan",
          goal,
          presetDays: intent.days,
          presetMinutes: intent.dailyMinutes,
          sourceText: content,
        });
        return;
      }
    }

    // "Make flashcards for X": ask the setup questions first, then generate.
    if (!retry && !generated) {
      const intent = detectFlashcardIntent(content);
      const lastDeck = [...messages]
        .reverse()
        .map((message) =>
          message.role === "assistant" ? deckOf(message.content) : null,
        )
        .find(Boolean);
      const topic =
        intent?.topic ||
        (intent ? (attachedIds.length ? "your attached files" : lastDeck?.title) : "");
      if (intent && topic) {
        const kept =
          wizard || (messages.at(-1)?.role === "user" && error)
            ? messages.slice(0, -1)
            : messages;
        setMessages([...kept, { role: "user", content, at: Date.now() }]);
        setInput("");
        setError("");
        setNotice("");
        stickRef.current = true;
        flashcardRef.current = null;
        setWizard({
          kind: "flashcards",
          topic,
          presetCount: intent.count,
          sourceText: content,
        });
        return;
      }
    }

    if (generated) flashcardRef.current = generated;
    else if (!retry) flashcardRef.current = null;
    // A normal message replaces any unanswered setup card (and its dangling question).
    const dropDangling = !retry && Boolean(wizard);
    setWizard(null);
    setMakingLabel(
      generated?.studyPlan
        ? "Building your study plan"
        : generated?.flashcards
          ? "Making your flashcards"
          : null,
    );
    const base = retry
      ? messages
      : dropDangling || (messages.at(-1)?.role === "user" && error)
        ? messages.slice(0, -1)
        : messages;
    const nextMessages = retry
      ? base
      : [...base, { role: "user" as const, content, at: Date.now() }];
    if (!retry) {
      setMessages(nextMessages);
      setInput("");
    }
    const runId = ++runRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    stickRef.current = true;
    setLoading(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          today: localDateString(),
          messages: conversationId
            ? [toPayload(nextMessages.at(-1)!)]
            : nextMessages.slice(-100).map(toPayload),
          ...(conversationId ? { conversationId } : {}),
          ...(attachedIds.length ? { resourceIds: attachedIds } : {}),
          ...(generated?.flashcards ? { flashcards: generated.flashcards } : {}),
          ...(generated?.studyPlan ? { studyPlan: generated.studyPlan } : {}),
        }),
      });

      const engineHeader = response.headers.get("X-AI-Engine");
      if (engineHeader)
        setEngine(engineHeader.startsWith("groq") ? "Groq" : "Gemini");

      if (!response.ok) {
        // Problems found before any text exists arrive as a normal JSON error.
        let data: { error?: string } | null = null;
        try {
          data = JSON.parse(await response.text()) as { error?: string };
        } catch {
          /* A proxy may return a plain-text error page. */
        }
        const statusText = response.statusText ? ` ${response.statusText}` : "";
        throw new Error(
          data?.error ??
            `The AI service returned HTTP ${response.status}${statusText}. Check the deployment's function logs.`,
        );
      }
      if (!response.body)
        throw new Error(
          "Your browser could not read the reply as it arrived. Please try again.",
        );

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let reply = "";
      let sources: ChatSource[] = [];
      const created: CreatedTask[] = [];
      let finished = false;
      let streamError = "";
      let frame = 0;
      const replyAt = Date.now();

      // Draw at most once per screen refresh so long answers stay smooth.
      const draw = () => {
        frame = 0;
        if (runRef.current === runId)
          setMessages([
            ...nextMessages,
            { role: "assistant", content: reply, at: replyAt },
          ]);
      };

      const handleLine = (line: string) => {
        if (!line.trim()) return;
        let event: StreamEvent;
        try {
          event = JSON.parse(line) as StreamEvent;
        } catch {
          return;
        }
        if (event.type === "delta") {
          reply += event.text;
          if (!frame) frame = window.requestAnimationFrame(draw);
        } else if (event.type === "done") {
          finished = true;
          sources = event.sources ?? [];
        } else if (event.type === "error") {
          streamError =
            event.error || "Something went wrong while writing the reply.";
        } else if (event.type === "tasks") {
          created.push(...event.tasks);
          notifyTasksChanged();
        }
      };

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handleLine);
      }
      handleLine(buffer + decoder.decode());
      if (frame) window.cancelAnimationFrame(frame);

      if (runRef.current !== runId) return;
      if (streamError) throw new Error(streamError);
      if (!finished)
        throw new Error(
          "The connection was interrupted before the reply finished. Please try again.",
        );
      if (!reply.trim())
        throw new Error("Gemini returned an empty reply. Please try again.");

      const cutNames = [
        ...new Set(
          sources
            .filter((source) => source.truncated)
            .map((source) => source.name),
        ),
      ];
      const note = cutNames.length
        ? `Only the first part of ${cutNames.join(", ")} fit into this answer, so details from later pages may be missing.`
        : undefined;
      setMessages([
        ...nextMessages,
        {
          role: "assistant",
          content: reply.trim(),
          at: replyAt,
          ...(note ? { note } : {}),
          ...(sources.length ? { sources } : {}),
          ...(created.length ? { tasks: created } : {}),
        },
      ]);
      if (conversationId) void loadList();
    } catch (err) {
      if (
        runRef.current !== runId ||
        (err instanceof DOMException && err.name === "AbortError")
      )
        return;
      // Drop any half-written reply: the server did not save it, so Try again starts clean.
      setMessages(nextMessages);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      if (runRef.current === runId) {
        setLoading(false);
        setMakingLabel(null);
      }
    }
  }

  function startNew() {
    runRef.current += 1;
    abortRef.current?.abort();
    setLoading(false);
    setMessages([]);
    setWizard(null);
    setInput("");
    setError("");
    setNotice("");
    setConversationId(null);
    setAttachedIds([]);
    setPickerOpen(false);
    setHistoryOpen(false);
    setDialog(null);
    setPendingHref(null);
    setPendingOpenId(null);
    setTabOverride(null);
  }

  function requestNew() {
    setPendingHref(null);
    setPendingOpenId(null);
    setMoreOpen(false);
    if (dirty) setDialog({ kind: "dirty" });
    else startNew();
  }

  async function saveConversation() {
    if (!dirty || messages.at(-1)?.role !== "assistant" || saving) return false;
    setSaving(true);
    try {
      const response = await fetch("/api/ai/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages.map(toPayload) }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error ?? "Could not save this conversation.");
      setConversationId(data.conversation.id);
      setNotice("Conversation saved.");
      await loadList();
      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save this conversation.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveAndContinue() {
    const saved = await saveConversation();
    if (!saved) return;
    const destination = pendingHref;
    const openId = pendingOpenId;
    setPendingOpenId(null);
    if (destination) router.push(destination);
    else if (openId) {
      setPendingHref(null);
      setDialog(null);
      void openConversation(openId, true);
    } else startNew();
  }

  function discardAndContinue() {
    const destination = pendingHref;
    const openId = pendingOpenId;
    setDialog(null);
    setPendingOpenId(null);
    if (destination) router.push(destination);
    else if (openId) {
      setPendingHref(null);
      void openConversation(openId, true);
    } else startNew();
  }

  async function openConversation(id: string, force = false) {
    if (dirty && !force) {
      setPendingOpenId(id);
      setPendingHref(null);
      setDialog({ kind: "dirty" });
      return;
    }
    runRef.current += 1;
    abortRef.current?.abort();
    setLoading(false);
    setHistoryOpen(false);
    setMenuId(null);
    setWizard(null);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/ai/conversations/${encodeURIComponent(id)}`,
        { cache: "no-store" },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error ?? "Could not open this conversation.");
      setAttachedIds([]);
      setConversationId(id);
      setTabOverride(null);
      setMessages(
        data.conversation.messages.map(
          (message: Message & { createdAt?: string }) => ({
            role: message.role,
            content: message.content,
            ...(message.createdAt ? { at: message.createdAt } : {}),
          }),
        ),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not open this conversation.",
      );
    }
  }

  async function renameConversation(id: string) {
    const title = renameValue.trim();
    if (!title || title.length > 120) return;
    const response = await fetch(
      `/api/ai/conversations/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      },
    );
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? "Could not rename conversation.");
      return;
    }
    setConversations((items) =>
      items.map((item) => (item.id === id ? { ...item, title } : item)),
    );
    setRenamingId(null);
    setNotice("Conversation renamed.");
  }

  async function deleteConversation(id: string) {
    const response = await fetch(
      `/api/ai/conversations/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (!response.ok) {
      setError("Could not delete conversation.");
      return;
    }
    setConversations((items) => items.filter((item) => item.id !== id));
    setPinned((ids) => {
      const next = ids.filter((item) => item !== id);
      try {
        window.localStorage.setItem(PIN_KEY, JSON.stringify(next));
      } catch {
        /* Pins are a convenience only. */
      }
      return next;
    });
    if (conversationId === id) startNew();
    setDialog(null);
  }

  function togglePin(id: string) {
    setPinned((ids) => {
      const next = ids.includes(id)
        ? ids.filter((item) => item !== id)
        : [id, ...ids];
      try {
        window.localStorage.setItem(PIN_KEY, JSON.stringify(next));
      } catch {
        /* Pins are a convenience only. */
      }
      return next;
    });
    setMenuId(null);
  }

  async function copyReply(content: string, index: number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      window.setTimeout(() => setCopiedIndex(null), 1500);
    } catch {
      setNotice("Could not copy this response.");
    }
  }

  function dismissDialog() {
    setDialog(null);
    setPendingHref(null);
    setPendingOpenId(null);
  }

  function toggleFile(id: string) {
    setAttachedIds((ids) =>
      ids.includes(id)
        ? ids.filter((item) => item !== id)
        : ids.length >= MAX_ATTACHED_DOCUMENTS
          ? ids
          : [...ids, id],
    );
  }

  /** Puts a starter prompt in the message box so the person only has to finish it. */
  function applyTool(tool: ToolAction) {
    setInput(tool.prompt);
    setPanelOpen(false);
    if (tool.needsFile && attachedIds.length === 0 && files.length > 0)
      setPickerOpen(true);
    window.setTimeout(() => {
      const box = composerRef.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, 30);
  }

  function togglePanel() {
    if (window.matchMedia("(min-width: 1280px)").matches)
      setPanelHidden((hidden) => !hidden);
    else setPanelOpen(true);
  }

  function toggleSidebar() {
    if (window.matchMedia("(min-width: 1024px)").matches)
      setSidebarHidden((hidden) => !hidden);
    else setHistoryOpen(false);
  }

  const needle = query.trim().toLowerCase();
  const matches = (item: Conversation) =>
    item.title.toLowerCase().includes(needle);
  const pinnedItems = conversations.filter(
    (item) => pinned.includes(item.id) && matches(item),
  );
  const recentAll = conversations.filter(
    (item) => !pinned.includes(item.id) && matches(item),
  );
  const recentItems =
    showAll || needle ? recentAll : recentAll.slice(0, RECENT_LIMIT);
  const lastIndex = messages.length - 1;

  function renderRow(item: Conversation) {
    const active = conversationId === item.id;
    const isPinned = pinned.includes(item.id);
    const renamingHere =
      renamingId === item.id && renameWhere === "sidebar";
    return (
      <li key={item.id}>
        <div className={cn("zg-row group min-h-9", active && "zg-row-active")}>
          {renamingHere ? (
            <form
              className="flex min-w-0 flex-1 gap-1 py-0.5"
              onSubmit={(event) => {
                event.preventDefault();
                void renameConversation(item.id);
              }}
            >
              <input
                autoFocus
                maxLength={120}
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setRenamingId(null);
                }}
                aria-label="Conversation title"
                className={cn("zg-input min-w-0 flex-1 px-2.5 py-1.5 text-sm", zgFocus)}
              />
              <button
                type="submit"
                aria-label="Save title"
                className={cn("zg-icon-btn size-9", zgFocus)}
              >
                <Check size={15} />
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void openConversation(item.id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-3 py-2 pl-3 text-left text-[12.6px]",
                  active ? "font-medium text-foreground" : "text-foreground/85",
                  zgFocus,
                )}
              >
                {isPinned ? (
                  <Pin
                    size={17}
                    aria-hidden="true"
                    className="shrink-0 text-muted-foreground"
                  />
                ) : (
                  <MessageCircle
                    size={17}
                    aria-hidden="true"
                    className="shrink-0 text-muted-foreground"
                  />
                )}
                <span className="truncate">{item.title}</span>
              </button>
              <button
                type="button"
                aria-label={`Options for ${item.title}`}
                aria-expanded={menuId === item.id}
                onClick={() => setMenuId(menuId === item.id ? null : item.id)}
                className={cn(
                  "zg-icon-btn mr-1 size-9 shrink-0 transition",
                  active || menuId === item.id
                    ? "opacity-100"
                    : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100",
                  zgFocus,
                )}
              >
                <MoreHorizontal size={17} />
              </button>
            </>
          )}
        </div>
        {menuId === item.id && (
          <div className="zg-glass-sm mx-1 mb-1 mt-1 flex items-center gap-1 rounded-xl p-1">
            <button
              type="button"
              onClick={() => togglePin(item.id)}
              className={cn("zg-menu-btn flex-1", zgFocus)}
            >
              {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
              {isPinned ? "Unpin" : "Pin"}
            </button>
            <button
              type="button"
              onClick={() => {
                setRenameWhere("sidebar");
                setRenamingId(item.id);
                setRenameValue(item.title);
                setMenuId(null);
              }}
              className={cn("zg-menu-btn flex-1", zgFocus)}
            >
              <Pencil size={14} /> Rename
            </button>
            <button
              type="button"
              onClick={() => {
                setDialog({ kind: "delete", id: item.id });
                setMenuId(null);
              }}
              className={cn("zg-menu-btn flex-1 hover:text-red-500", zgFocus)}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </li>
    );
  }

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2.5 px-4 pb-1 pt-4">
        <Image
          src="/Logo.svg"
          alt=""
          width={22}
          height={24}
          priority
          className="size-6 shrink-0 object-contain"
        />
        <p className="text-[14.4px] font-semibold tracking-[-0.02em] text-foreground">
          Zohra AI
        </p>
        <span className="zg-badge">AI</span>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Collapse sidebar"
          className={cn("zg-icon-btn ml-auto size-9", zgFocus)}
        >
          <PanelLeft size={20} className="hidden lg:block" />
          <X size={19} className="lg:hidden" />
        </button>
      </div>

      <div className="px-3.5 pt-3">
        <button
          type="button"
          onClick={requestNew}
          className={cn(
            "zg-btn-primary flex h-11 w-full items-center gap-3 px-3.5 text-[12.6px] font-medium",
            zgFocus,
          )}
        >
          <Plus size={20} aria-hidden="true" />
          New chat
          <span className="zg-kbd ml-auto hidden sm:inline-flex">
            {shortcutKey} N
          </span>
        </button>
      </div>

      <div className="px-3.5 pt-2.5">
        <label className="zg-search relative block">
          <span className="sr-only">Search conversations</span>
          <Search
            size={19}
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search conversations..."
            className={cn(
              "h-10 w-full bg-transparent pl-10 pr-14 text-[12.15px] text-foreground placeholder:text-muted-foreground",
              zgFocus,
              "rounded-[inherit]",
            )}
          />
          <span className="zg-kbd pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
            {shortcutKey} K
          </span>
        </label>
      </div>

      <nav
        aria-label="Conversations"
        className="zg-scroll mt-4 flex-1 overflow-y-auto px-2.5 pb-2.5"
      >
        {pinnedItems.length > 0 && (
          <section className="mb-5">
            <h2 className="px-3 pb-1.5 text-[13.5px] font-medium text-muted-foreground">
              Pinned
            </h2>
            <ul>{pinnedItems.map(renderRow)}</ul>
          </section>
        )}

        <section>
          <h2 className="px-3 pb-1.5 text-[13.5px] font-medium text-muted-foreground">
            Recent
          </h2>
          <ul>
            {!conversationId && !needle && (
              <li>
                <div className="zg-row zg-row-active">
                  <span className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-3 text-[12.6px] font-medium text-foreground">
                    <MessageCircle
                      size={17}
                      aria-hidden="true"
                      className="shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">New Chat</span>
                  </span>
                  <span className="mr-1 grid size-9 shrink-0 place-items-center text-muted-foreground">
                    <MoreHorizontal size={17} aria-hidden="true" />
                  </span>
                </div>
              </li>
            )}
            {recentItems.map(renderRow)}
          </ul>
          {conversations.length === 0 && (
            <p className="px-3 py-3 text-sm leading-6 text-muted-foreground">
              Chats you save will be listed here.
            </p>
          )}
          {conversations.length > 0 &&
            pinnedItems.length + recentAll.length === 0 && (
              <p className="px-3 py-3 text-sm leading-6 text-muted-foreground">
                No chats match &ldquo;{query}&rdquo;.
              </p>
            )}
          {!needle && recentAll.length > RECENT_LIMIT && (
            <button
              type="button"
              onClick={() => setShowAll((all) => !all)}
              className={cn(
                "mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-[13.05px] text-foreground/80 hover:text-foreground",
                zgFocus,
              )}
            >
              {showAll ? "Show less" : "Show more"}
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={cn("transition", showAll && "rotate-180")}
              />
            </button>
          )}
        </section>
      </nav>

      <div className="zg-divider flex items-center gap-3 px-4 py-3">
        <span className="zg-avatar-user grid size-11 shrink-0 place-items-center rounded-full text-[13.5px] font-semibold">
          {userInitials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-tight text-foreground">
            {userName ?? "Your account"}
          </p>
          <p className="mt-0.5 truncate text-[11.7px] text-muted-foreground">
            {userEmail ?? "Signed in"}
          </p>
        </div>
        <Link
          href="/dashboard"
          aria-label="Back to dashboard"
          className={cn("zg-icon-btn size-9 shrink-0", zgFocus)}
        >
          <LayoutDashboard size={18} />
        </Link>
        <Link
          href="/settings"
          aria-label="Settings"
          className={cn("zg-icon-btn size-9 shrink-0", zgFocus)}
        >
          <Settings size={19} />
        </Link>
      </div>
    </div>
  );

  const toolsPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 px-6 pb-3 pt-6">
        <Layers
          size={24}
          strokeWidth={1.7}
          aria-hidden="true"
          className="shrink-0 text-foreground"
        />
        <h2 className="text-[16.2px] font-semibold tracking-[-0.01em] text-foreground">
          Context &amp; Tools
        </h2>
        <button
          type="button"
          onClick={() => setPanelOpen(false)}
          aria-label="Close context and tools"
          className={cn("zg-icon-btn ml-auto size-9 xl:hidden", zgFocus)}
        >
          <X size={18} />
        </button>
      </div>

      <div role="tablist" aria-label="Context and tools" className="zg-tabs mx-6 flex">
        {(
          [
            ["context", "Context"],
            ["tools", "Tools"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTabOverride(id)}
            className={cn("zg-tab flex-1", tab === id && "zg-tab-on", zgFocus)}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        aria-label={tab === "context" ? "Context" : "Tools"}
        className="zg-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-5"
      >
        {tab === "context" ? (
          <>
            <h3 className="px-1 text-[15.3px] font-semibold text-foreground">
              Your context
            </h3>
            <p className="mt-1.5 px-1 text-[12.6px] leading-[1.45] text-muted-foreground">
              Give Zohra AI relevant information to get more accurate and
              personalized help.
            </p>
            <div className="mt-4 space-y-2.5">
              {contextLinks.map((item) => (
                <PanelCard key={item.title} {...item} />
              ))}
            </div>
            <h3 className="mt-7 px-1 text-[15.3px] font-semibold text-foreground">
              Your resources
            </h3>
            <div className="mt-3 space-y-2.5">
              {resourceLinks.map((item) => (
                <PanelCard key={item.title} {...item} compact />
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2.5">
              {mainTools.map((tool) => (
                <PanelCard
                  key={tool.title}
                  icon={tool.icon}
                  title={tool.title}
                  subtitle={tool.subtitle}
                  onClick={() => applyTool(tool)}
                />
              ))}
            </div>
            <h3 className="mt-7 px-1 text-[14.4px] font-semibold text-foreground">
              More Tools
            </h3>
            <div className="mt-3 space-y-2.5">
              {moreTools.map((tool) => (
                <PanelCard
                  key={tool.title}
                  icon={tool.icon}
                  title={tool.title}
                  onClick={() => applyTool(tool)}
                  compact
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <section className="zg relative flex h-dvh min-h-[380px] w-full overflow-hidden text-foreground">
      <div aria-hidden="true" className="zg-bg absolute inset-0" />

      <div className="relative z-10 flex h-full w-full gap-3 p-3">
        <aside
          aria-hidden={sidebarHidden}
          inert={sidebarHidden}
          className={cn(
            "zg-glass hidden shrink-0 overflow-hidden rounded-[24px] lg:block",
            "transition-[width,opacity] duration-300 ease-in-out motion-reduce:transition-none",
            sidebarHidden
              ? "pointer-events-none w-0 border-transparent opacity-0"
              : "w-[300px] opacity-100",
          )}
        >
          {sidebar}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[61.2px] shrink-0 items-center justify-between gap-3 px-1 sm:px-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                aria-label="Open saved conversations"
                onClick={() => setHistoryOpen(true)}
                className={cn("zg-icon-btn size-10 shrink-0 lg:hidden", zgFocus)}
              >
                <Menu size={20} />
              </button>
              {sidebarHidden && (
                <button
                  type="button"
                  aria-label="Show sidebar"
                  onClick={() => setSidebarHidden(false)}
                  className={cn(
                    "zg-icon-btn hidden size-10 shrink-0 lg:grid",
                    zgFocus,
                  )}
                >
                  <PanelLeft size={20} />
                </button>
              )}
              {hasChat ? (
                <Link
                  href="/dashboard"
                  aria-label="Back to dashboard"
                  className={cn("zg-icon-btn size-10 shrink-0", zgFocus)}
                >
                  <ArrowLeft size={21} />
                </Link>
              ) : (
                <MessageCircle
                  size={26}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="hidden shrink-0 text-foreground sm:block"
                />
              )}
              <div className="min-w-0">
                {renamingId && renamingId === conversationId && renameWhere === "header" ? (
                  <form
                    className="flex items-center gap-1"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void renameConversation(renamingId);
                    }}
                  >
                    <input
                      autoFocus
                      maxLength={120}
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setRenamingId(null);
                      }}
                      aria-label="Conversation title"
                      className={cn("zg-input h-9 w-[min(46vw,320px)] px-3 text-[14.4px]", zgFocus)}
                    />
                    <button
                      type="submit"
                      aria-label="Save title"
                      className={cn("zg-icon-btn size-9", zgFocus)}
                    >
                      <Check size={16} />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2">
                    <h1 className="truncate text-[18px] font-semibold leading-tight tracking-[-0.01em] text-foreground">
                      {conversationId
                        ? activeTitle
                        : messages.length > 0
                          ? "New conversation"
                          : "New Chat"}
                    </h1>
                    {conversationId && (
                      <button
                        type="button"
                        aria-label="Rename conversation"
                        onClick={() => {
                          setRenameWhere("header");
                          setRenamingId(conversationId);
                          setRenameValue(activeTitle);
                        }}
                        className={cn(
                          "zg-icon-btn size-8 shrink-0 text-muted-foreground",
                          zgFocus,
                        )}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                  </div>
                )}
                <p className="mt-0.5 truncate text-[11.7px] text-muted-foreground">
                  {conversationId && activeConversation
                    ? `Last updated ${formatUpdated(activeConversation.updatedAt)}`
                    : messages.length > 0
                      ? "Not saved yet"
                      : attachedIds.length
                        ? `Answering from ${attachedIds.length} of your file${attachedIds.length > 1 ? "s" : ""}`
                        : "Start a conversation with Zohra AI"}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span
                className="zg-chip hidden sm:inline-flex"
                title="The engine that answered last. Zohra picks it automatically."
              >
                <Sparkles size={17} aria-hidden="true" />
                {engine}
              </span>
              <span className="zg-chip hidden md:inline-flex">
                <BookOpen size={17} aria-hidden="true" />
                Study mode
              </span>
              {dirty && !loading && messages.at(-1)?.role === "assistant" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConversation()}
                  className={cn("zg-chip hover:text-foreground disabled:opacity-50", zgFocus)}
                >
                  <Save size={16} aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {saving ? "Saving" : "Save chat"}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={togglePanel}
                aria-label="Show context and tools"
                className={cn("zg-icon-btn size-10", zgFocus)}
              >
                <PanelRight size={20} />
              </button>
              <div ref={moreRef} className="relative">
                <button
                  type="button"
                  aria-label="More options"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((open) => !open)}
                  className={cn("zg-chip size-[41.4px] justify-center !px-0", zgFocus)}
                >
                  <MoreHorizontal size={20} />
                </button>
                {moreOpen && (
                  <div
                    role="menu"
                    className="zg-glass-strong absolute right-0 top-[calc(100%+8px)] z-30 w-56 rounded-2xl p-1.5"
                  >
                    {dirty &&
                      !loading &&
                      messages.at(-1)?.role === "assistant" && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                            void saveConversation();
                          }}
                          className={cn("zg-menu-item", zgFocus)}
                        >
                          <Save size={16} /> Save chat
                        </button>
                      )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={requestNew}
                      className={cn("zg-menu-item", zgFocus)}
                    >
                      <Plus size={16} /> New chat
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setTheme(resolvedTheme === "light" ? "dark" : "light");
                        setMoreOpen(false);
                      }}
                      className={cn("zg-menu-item", zgFocus)}
                    >
                      <Sun size={16} className="hidden dark:block" />
                      <Moon size={16} className="block dark:hidden" />
                      <span className="hidden dark:inline">Light mode</span>
                      <span className="dark:hidden">Dark mode</span>
                    </button>
                    <Link
                      href="/dashboard"
                      role="menuitem"
                      className={cn("zg-menu-item", zgFocus)}
                    >
                      <LayoutDashboard size={16} /> Back to dashboard
                    </Link>
                    {conversationId && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          setDialog({ kind: "delete", id: conversationId });
                        }}
                        className={cn("zg-menu-item hover:!text-red-500", zgFocus)}
                      >
                        <Trash2 size={16} /> Delete chat
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>

          <div
            onScroll={(event) => {
              const el = event.currentTarget;
              stickRef.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            }}
            className="zg-scroll flex-1 overflow-y-auto px-1 py-4 sm:px-4"
          >
            {messages.length === 0 ? (
              <div className="mx-auto flex min-h-full max-w-[860px] flex-col items-center justify-center pb-6 text-center">
                <div className="zg-glass-sm grid size-[64.8px] place-items-center rounded-2xl p-3">
                  <Image
                    src="/Logo.svg"
                    alt="Zohra logo"
                    width={36}
                    height={40}
                    priority
                    className="h-full w-full object-contain"
                  />
                </div>
                <h2 className="mt-7 text-[23.4px] font-bold leading-[1.2] tracking-[-0.03em] text-foreground sm:text-[28.8px]">
                  {attachedIds.length
                    ? "What should Zohra do with your files?"
                    : "How can I help with your studies?"}
                </h2>
                <p className="mt-3 max-w-[48ch] text-[12.6px] leading-[1.55] text-muted-foreground">
                  {attachedIds.length
                    ? "Ask anything about them, or start with one of the options below."
                    : "Ask questions, explain concepts, summarize notes, solve problems, or create a study plan — tailored to your courses and goals."}
                </p>

                <div className="mt-7 grid w-full gap-3 text-left sm:grid-cols-2">
                  {heroTools.map((tool) => (
                    <button
                      key={tool.title}
                      type="button"
                      onClick={() => applyTool(tool)}
                      className={cn(
                        "zg-card flex min-h-[66.6px] items-center gap-3 px-3.5 py-3",
                        zgFocus,
                      )}
                    >
                      <span className="zg-tile size-12 rounded-xl">
                        <tool.icon size={22} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-semibold leading-tight text-foreground">
                          {tool.title}
                        </span>
                        <span className="mt-1 block text-[11.25px] leading-snug text-muted-foreground">
                          {tool.subtitle}
                        </span>
                      </span>
                      <ArrowRight
                        size={20}
                        aria-hidden="true"
                        className="shrink-0 text-foreground/80"
                      />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-[900px] pb-6">
                {messages.map((message, index) =>
                  message.role === "user" ? (
                    <div
                      key={`${index}-user`}
                      className="mt-5 flex items-start justify-end gap-3 first:mt-0"
                    >
                      <div className="flex min-w-0 max-w-[85%] flex-col items-end sm:max-w-[75%]">
                        <p className="zg-user-bubble whitespace-pre-wrap break-words px-4 py-2.5 text-[12.6px] leading-[1.55]">
                          {message.content}
                        </p>
                        {formatTime(message.at) && (
                          <span className="mt-1.5 px-1 text-[11.25px] text-muted-foreground">
                            {formatTime(message.at)}
                          </span>
                        )}
                      </div>
                      <span className="zg-avatar-user grid size-11 shrink-0 place-items-center rounded-full text-[13.05px] font-semibold">
                        {userInitials}
                      </span>
                    </div>
                  ) : (
                    <article
                      key={`${index}-assistant`}
                      className="mt-5 flex items-start gap-3"
                    >
                      <span className="hidden sm:block">
                        <AiAvatar size="lg" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3 px-1">
                          <p className="text-[12.6px] font-semibold text-foreground">
                            Zohra AI
                          </p>
                          {formatTime(message.at) && (
                            <span className="text-[11.25px] text-muted-foreground">
                              {formatTime(message.at)}
                            </span>
                          )}
                        </div>
                        <div
                          className={cn(
                            "mt-2",
                            !isCardReply(message.content) &&
                              "zg-reply px-4 pb-3.5 pt-3.5 sm:px-5",
                          )}
                        >
                          {deckOf(message.content) ? (
                            <FlashcardDeckView deck={deckOf(message.content)!} />
                          ) : planOf(message.content) ? (
                            <StudyPlanView plan={planOf(message.content)!} />
                          ) : isCardReply(message.content) ? (
                            <p className="px-1 text-[12.6px] text-muted-foreground">
                              Getting your cards ready…
                            </p>
                          ) : (
                            <FormattedReply content={message.content} />
                          )}
                          {message.tasks && message.tasks.length > 0 && (
                            <div className="zg-note mt-4 p-3.5">
                              <p className="text-sm font-medium">
                                Added {message.tasks.length} task
                                {message.tasks.length > 1 ? "s" : ""}
                              </p>
                              <ul className="mt-1.5 space-y-1 text-sm text-muted-foreground">
                                {message.tasks.map((task) => (
                                  <li key={task.id}>
                                    {task.title}
                                    {task.dueDate
                                      ? `, ${formatTaskDate(task.dueDate)}`
                                      : ""}
                                  </li>
                                ))}
                              </ul>
                              <Link
                                href="/calendar"
                                className="mt-2 inline-block text-sm font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-300"
                              >
                                See it in the calendar
                              </Link>
                            </div>
                          )}
                          {loading && index === lastIndex && !isCardReply(message.content) && (
                            <span
                              aria-hidden="true"
                              className="ml-0.5 inline-block h-[1.1em] w-[1.8px] animate-pulse bg-emerald-400 align-text-bottom"
                            />
                          )}
                          {message.sources && message.sources.length > 0 && (
                            <ul
                              className="mt-4 flex flex-wrap gap-1.5"
                              aria-label="Files used for this answer"
                            >
                              {message.sources.map((source) => (
                                <li
                                  key={source.id}
                                  className="zg-chip !h-8 max-w-full !px-2.5 text-[11.7px]"
                                >
                                  <FileText size={13} className="shrink-0" />
                                  <span className="max-w-[216px] truncate">
                                    {source.name}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                          {message.note && (
                            <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.7px] leading-5 text-amber-900 dark:text-amber-200">
                              {message.note}
                            </p>
                          )}
                          {!(loading && index === lastIndex) && (
                            <div className="mt-4 flex flex-wrap items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const deck = deckOf(message.content);
                                  const plan = planOf(message.content);
                                  void copyReply(
                                    deck
                                      ? deckToText(deck)
                                      : plan
                                        ? planToText(plan)
                                        : message.content,
                                    index,
                                  );
                                }}
                                className={cn("zg-pill", zgFocus)}
                              >
                                {copiedIndex === index ? (
                                  <Check size={16} />
                                ) : (
                                  <Copy size={16} />
                                )}
                                {copiedIndex === index ? "Copied" : "Copy"}
                              </button>
                              {index === lastIndex && !isCardReply(message.content) && (
                                <button
                                  type="button"
                                  disabled={loading}
                                  onClick={() =>
                                    void sendMessage(
                                      "Turn the key steps from your last answer into study tasks.",
                                    )
                                  }
                                  className={cn("zg-pill", zgFocus)}
                                >
                                  <CircleCheck size={16} />
                                  Create Tasks
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  ),
                )}

                {wizard && !loading && (
                  <article className="mt-5 flex items-start gap-3">
                    <span className="hidden sm:block">
                      <AiAvatar size="lg" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="px-1 text-[12.6px] font-semibold text-foreground">
                        Zohra AI
                      </p>
                      <p className="mt-1 px-1 text-[12.6px] text-muted-foreground">
                        {wizard.kind === "plan"
                          ? "A few quick questions so the plan fits your week."
                          : "Quick setup so the cards fit you."}
                      </p>
                      <div className="mt-3">
                        {wizard.kind === "flashcards" ? (
                          <FlashcardSetup
                            key={wizard.sourceText}
                            topic={wizard.topic}
                            presetCount={wizard.presetCount}
                            onSubmit={(request) => {
                              void sendMessage(
                                messages.at(-1)?.content ?? wizard.sourceText,
                                true,
                                { flashcards: request },
                              );
                            }}
                            onCancel={cancelWizard}
                          />
                        ) : (
                          <ChoiceSetup
                            key={wizard.sourceText}
                            eyebrow="Study plan"
                            subject={wizard.goal}
                            steps={planSteps(wizard.presetDays, wizard.presetMinutes)}
                            onSubmit={(answers) => {
                              void sendMessage(
                                messages.at(-1)?.content ?? wizard.sourceText,
                                true,
                                {
                                  studyPlan: {
                                    goal: wizard.goal,
                                    days: Number(answers.days ?? wizard.presetDays),
                                    dailyMinutes: Number(
                                      answers.minutes ?? wizard.presetMinutes,
                                    ),
                                    level: answers.level as PlanLevel,
                                    rest: answers.rest as PlanRest,
                                  },
                                },
                              );
                            }}
                            onCancel={cancelWizard}
                          />
                        )}
                      </div>
                    </div>
                  </article>
                )}

                {loading && messages.at(-1)?.role !== "assistant" && (
                  <div
                    className="mt-7 flex items-center gap-3.5 text-[12.6px] text-muted-foreground"
                    role="status"
                    aria-live="polite"
                  >
                    <span className="hidden sm:block">
                      <AiAvatar size="lg" />
                    </span>
                    <span className="zg-reply flex items-center gap-3 px-5 py-3.5">
                      <span aria-hidden="true" className="flex items-center gap-1">
                        {[0, 160, 320].map((delay) => (
                          <i
                            key={delay}
                            className="size-1.5 animate-bounce rounded-full bg-emerald-400 motion-reduce:animate-none"
                            style={{ animationDelay: `${delay}ms` }}
                          />
                        ))}
                      </span>
                      {makingLabel ?? "Thinking"}
                    </span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[12.6px] leading-6 text-foreground"
                  >
                    <p>{error}</p>
                    {messages.at(-1)?.role === "user" && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          void sendMessage(
                            messages.at(-1)!.content,
                            true,
                            flashcardRef.current ?? undefined,
                          )
                        }
                        className={cn(
                          "mt-1 font-semibold underline underline-offset-4",
                          zgFocus,
                        )}
                      >
                        Try again
                      </button>
                    )}
                  </div>
                )}
                {notice && (
                  <p
                    role="status"
                    className="mt-6 text-[11.7px] text-muted-foreground"
                  >
                    {notice}
                  </p>
                )}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          <footer className="shrink-0 px-1 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1 sm:px-4 sm:pb-1">
            <form
              ref={formRef}
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage();
              }}
              className="relative mx-auto max-w-[900px]"
            >
              {pickerOpen && (
                <div
                  role="dialog"
                  aria-label="Choose files to ask about"
                  className="zg-glass-strong zg-scroll absolute bottom-full left-0 right-0 z-20 mb-3 max-h-64 overflow-y-auto rounded-2xl p-2"
                >
                  <p className="px-3 pb-1 pt-1.5 text-[11.7px] text-muted-foreground">
                    Choose up to {MAX_ATTACHED_DOCUMENTS} files to ask about
                  </p>
                  {files.length === 0 ? (
                    <p className="px-3 py-3 text-sm leading-6 text-muted-foreground">
                      No files are ready yet. Add a PDF on the{" "}
                      <Link
                        href="/upload"
                        className="font-medium text-emerald-600 underline underline-offset-4 dark:text-emerald-300"
                      >
                        Upload
                      </Link>{" "}
                      page and wait for its text to be read.
                    </p>
                  ) : (
                    files.map((file) => {
                      const attached = attachedIds.includes(file.id);
                      const full =
                        !attached &&
                        attachedIds.length >= MAX_ATTACHED_DOCUMENTS;
                      return (
                        <button
                          key={file.id}
                          type="button"
                          disabled={full}
                          aria-pressed={attached}
                          onClick={() => toggleFile(file.id)}
                          className={cn(
                            "zg-menu-item",
                            attached && "zg-row-active",
                            "disabled:cursor-not-allowed disabled:opacity-40",
                            zgFocus,
                          )}
                        >
                          <FileText
                            size={16}
                            className="shrink-0 text-muted-foreground"
                          />
                          <span className="min-w-0 flex-1 truncate text-left">
                            {file.originalName}
                          </span>
                          {file.pageCount ? (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {file.pageCount} pages
                            </span>
                          ) : null}
                          {attached && (
                            <Check size={16} className="shrink-0 text-emerald-500" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              <div className="zg-composer">
                {attachedIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 px-4 pt-3.5">
                    {attachedIds.map((id) => {
                      const file = files.find((item) => item.id === id);
                      if (!file) return null;
                      return (
                        <span
                          key={id}
                          className="zg-chip !h-8 !gap-1.5 !pl-2.5 !pr-1 text-[11.7px]"
                        >
                          <FileText size={13} className="shrink-0" />
                          <span className="max-w-[198px] truncate">
                            {file.originalName}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${file.originalName}`}
                            onClick={() =>
                              setAttachedIds((ids) =>
                                ids.filter((item) => item !== id),
                              )
                            }
                            className={cn("zg-icon-btn size-6", zgFocus)}
                          >
                            <X size={12} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
                <textarea
                  ref={composerRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    attachedIds.length
                      ? "Ask about your files..."
                      : messages.length > 0
                        ? "Ask a follow-up question..."
                        : "Ask a question..."
                  }
                  aria-label="Message Zohra AI"
                  rows={1}
                  maxLength={4000}
                  disabled={loading}
                  className="block max-h-40 min-h-12 w-full resize-none overflow-y-auto bg-transparent px-4 pb-1 pt-3.5 text-[12.6px] leading-6 text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
                />
                <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Link
                      href="/upload"
                      aria-label="Upload a new file"
                      title="Upload a new file"
                      className={cn("zg-round-btn", zgFocus)}
                    >
                      <Plus size={21} />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setPickerOpen((open) => !open)}
                      aria-expanded={pickerOpen}
                      className={cn("zg-chip", zgFocus)}
                    >
                      <Paperclip size={17} aria-hidden="true" />
                      {attachedIds.length
                        ? `${attachedIds.length} attached`
                        : "Attach files"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerOpen((open) => !open)}
                      aria-expanded={pickerOpen}
                      className={cn("zg-chip hidden sm:inline-flex", zgFocus)}
                    >
                      <BookOpen size={17} aria-hidden="true" />
                      Use my resources
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {input.length > 3000 && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {input.length} / 4000
                      </span>
                    )}
                    <span className="zg-chip hidden md:inline-flex">
                      <BookOpen size={17} aria-hidden="true" />
                      Study mode
                    </span>
                    <button
                      type="submit"
                      disabled={loading || !input.trim()}
                      aria-label={loading ? "Zohra is thinking" : "Send message"}
                      className={cn(
                        "zg-send grid size-11 place-items-center",
                        zgFocus,
                      )}
                    >
                      {loading ? (
                        <LoaderCircle size={20} className="animate-spin" />
                      ) : (
                        <ArrowUp size={21} strokeWidth={2.4} />
                      )}
                    </button>
                  </div>
                </div>
              </div>
              <p className="mt-2 px-2 text-center text-[10.8px] leading-5 text-muted-foreground">
                <span className="hidden sm:inline">
                  Enter sends, Shift+Enter adds a line.{" "}
                </span>
                Zohra AI can make mistakes, so check anything important.
              </p>
            </form>
          </footer>
        </div>

        <aside
          aria-hidden={panelHidden}
          inert={panelHidden}
          className={cn(
            "zg-glass hidden shrink-0 overflow-hidden rounded-[24px] xl:block",
            "transition-[width,opacity] duration-300 ease-in-out motion-reduce:transition-none",
            panelHidden
              ? "pointer-events-none w-0 border-transparent opacity-0"
              : "w-[340px] opacity-100",
          )}
        >
          {toolsPanel}
        </aside>
      </div>

      {historyOpen && (
        <div
          className="absolute inset-0 z-30 lg:hidden"
          style={{ backgroundColor: "rgb(0 0 0 / 0.5)" }}
          onClick={() => setHistoryOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Saved conversations"
            onClick={(event) => event.stopPropagation()}
            className="zg-glass-strong m-2 h-[calc(100%-1rem)] w-[min(88vw,330px)] overflow-hidden rounded-[28px]"
          >
            {sidebar}
          </div>
        </div>
      )}

      {panelOpen && (
        <div
          className="absolute inset-0 z-30 flex justify-end xl:hidden"
          style={{ backgroundColor: "rgb(0 0 0 / 0.5)" }}
          onClick={() => setPanelOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Context and tools"
            onClick={(event) => event.stopPropagation()}
            className="zg-glass-strong m-2 h-[calc(100%-1rem)] w-[min(90vw,360px)] overflow-hidden rounded-[28px]"
          >
            {toolsPanel}
          </div>
        </div>
      )}

      {dialog && (
        <div
          className="absolute inset-0 z-40 grid place-items-center p-4"
          style={{ backgroundColor: "rgb(0 0 0 / 0.55)" }}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) dismissDialog();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-dialog-title"
            className="zg-glass-strong w-full max-w-[420px] rounded-3xl p-6 text-foreground"
          >
            <div className="flex items-start justify-between gap-4">
              <h2
                id="chat-dialog-title"
                className="text-[19.8px] font-semibold leading-tight"
              >
                {dialog.kind === "delete"
                  ? "Delete this conversation?"
                  : "Save this conversation?"}
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={dismissDialog}
                className={cn("zg-icon-btn -mr-2 -mt-1 size-10", zgFocus)}
              >
                <X size={17} />
              </button>
            </div>
            {dialog.kind === "dirty" ? (
              <>
                <p className="mt-2 text-[12.6px] leading-6 text-muted-foreground">
                  This chat isn&apos;t in your history yet. Save it before you
                  leave, or discard it.
                </p>
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={dismissDialog}
                    className={cn("zg-pill !border-transparent", zgFocus)}
                  >
                    Stay here
                  </button>
                  <button
                    type="button"
                    onClick={discardAndContinue}
                    className={cn("zg-pill", zgFocus)}
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    disabled={saving || messages.at(-1)?.role !== "assistant"}
                    onClick={() => void saveAndContinue()}
                    className={cn(
                      "zg-btn-primary inline-flex h-10 items-center gap-2 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50",
                      zgFocus,
                    )}
                  >
                    {saving ? "Saving" : "Save and continue"}
                  </button>
                </div>
                {messages.at(-1)?.role !== "assistant" && (
                  <p className="mt-3 text-right text-xs text-muted-foreground">
                    Retry the current reply before saving.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-2 text-[12.6px] leading-6 text-muted-foreground">
                  All of its messages will be removed from your saved chats.
                  This can&apos;t be undone.
                </p>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDialog(null)}
                    className={cn("zg-pill", zgFocus)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteConversation(dialog.id)}
                    className={cn(
                      "inline-flex h-10 items-center rounded-full bg-red-600 px-4 text-sm font-semibold text-red-50 hover:bg-red-700",
                      zgFocus,
                    )}
                  >
                    Delete conversation
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
