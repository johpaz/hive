import {
  AudioLines,
  LayoutDashboard,
  Bot,
  Layers,
  ScrollText,
  Activity,
  SlidersHorizontal,
  MessageSquare,
  Brain,
  ShieldAlert,
  Wrench,
  Server,
  User,
  Wand2,
  StickyNote,
  Clock,
  Video,
  Clapperboard,
  Globe,
  Hexagon,
  MonitorCog,
  Plug,
  type LucideProps,
} from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useCanvasStore } from "@/stores/canvasStore";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";

function Icon({ icon: IconComponent, ...props }: { icon: React.ComponentType<LucideProps> } & LucideProps) {
  return <IconComponent {...props} />;
}

const navItems = [
  { key: "dashboard", url: "/", icon: LayoutDashboard },
  { key: "webchat", url: "/chat", icon: MessageSquare },
  { key: "hivelive", url: "/voz", icon: AudioLines },
  { key: "agents", url: "/agents", icon: Bot },
  { key: "runs", url: "/runs", icon: Activity },
  { key: "channels", url: "/channels", icon: MessageSquare },
  { key: "providers", url: "/providers", icon: Brain },
  { key: "connectors", url: "/conectores", icon: Plug },
  { key: "office", url: "/office", icon: Hexagon },
  { key: "a2ui", url: "/a2ui", icon: Layers },
  { key: "meetings", url: "/meeting", icon: Video },
  { key: "videoStudio", url: "/video", icon: Clapperboard },
  { key: "apiClient", url: "/api-client", icon: Globe },
];

export const configGroups = [
  {
    key: "environment",
    items: [
      { id: "herramientas", key: "tools", icon: Wrench },
      { id: "mcp", key: "mcp", icon: Server },
      { id: "skills", key: "skills", icon: Wand2 },
      { id: "etica", key: "ethics", icon: ShieldAlert },
    ],
  },
  {
    key: "user",
    items: [
      { id: "perfil", key: "profile", icon: User },
    ],
  },
  {
    key: "system",
    items: [
      { id: "pantalla", key: "display", icon: MonitorCog },
    ],
  },
];

const cognitiveItems = [
  { key: "notes", url: "/notas", icon: StickyNote },
  { key: "cron", url: "/cron-jobs", icon: Clock },
];



export function AppSidebar() {
  const { t } = useTranslation("nav");
  const location = useLocation();
  const isConfigActive = location.pathname.startsWith("/settings");
  const unseenA2UICount = useCanvasStore((s) => s.unseenA2UICount);

  return (
    <Sidebar collapsible="icon" className="hive-sidebar border-r !top-12 bottom-auto !h-[calc(100svh-3rem)]">
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t("groups.navigation")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => (
                <SidebarMenuItem key={item.key}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={item.url}
                      end={item.url === "/"}
                      className="hive-sidebar-item group/item text-white/50 hover:text-white"
                      activeClassName="hive-sidebar-item--active text-blue-400 font-bold"
                    >
                      <Icon icon={item.icon as any} className="h-4 w-4 transition-transform group-hover/item:scale-110" />
                      <span className="flex-1">{t(`items.${item.key}`)}</span>
                      {item.url === "/a2ui" && unseenA2UICount > 0 && (
                        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-500 px-1 text-[9px] font-bold text-white">
                          {unseenA2UICount}
                        </span>
                      )}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              <div className="h-4" />
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-white/20">
                {t("groups.cognitive")}
              </p>
              {cognitiveItems.map((item) => (
                <SidebarMenuItem key={item.key}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={item.url}
                      className="hive-sidebar-item group/item text-white/50 hover:text-white"
                      activeClassName="hive-sidebar-item--active text-blue-400 font-bold"
                    >
                      <Icon icon={item.icon as any} className="h-4 w-4 transition-transform group-hover/item:scale-110" />
                      <span>{t(`items.${item.key}`)}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}

              <div className="h-4" />
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-white/20">
                {t("groups.system")}
              </p>
              {/* Ajustes del sistema — expands sub-items when active */}
              <Collapsible open={isConfigActive} asChild>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isConfigActive}>
                    <NavLink
                      to="/settings/herramientas"
                      className="hive-sidebar-item group/item text-white/50 hover:text-white"
                      activeClassName="hive-sidebar-item--active text-blue-400 font-bold"
                    >
                      <Icon icon={SlidersHorizontal as any} className="h-4 w-4 transition-transform group-hover/item:scale-110" />
                      <span>{t("items.settings")}</span>
                    </NavLink>
                  </SidebarMenuButton>

                  <CollapsibleContent>
                    {configGroups.map((group) => (
                      <div key={group.key}>
                        <p className="px-2 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-widest text-sidebar-foreground/40">
                          {t(`settingsGroups.${group.key}`)}
                        </p>
                        <SidebarMenuSub>
                          {group.items.map((item) => (
                            <SidebarMenuSubItem key={item.id}>
                              <SidebarMenuSubButton asChild>
                                <NavLink
                                  to={`/settings/${item.id}`}
                                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-white/40 hover:text-white hover:bg-white/5 transition-all text-xs"
                                  activeClassName="text-blue-400 bg-blue-500/5 font-semibold"
                                >
                                  <Icon icon={item.icon as any} className="h-3.5 w-3.5" />
                                  <span>{t(`settingsItems.${item.key}`)}</span>
                                </NavLink>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      </div>
                    ))}
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
