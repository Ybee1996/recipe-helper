import { BottomNav } from "@/components/BottomNav";
import { CalendarOverlay } from "@/components/CalendarOverlay";
import { CalendarProvider } from "@/components/CalendarProvider";
import { CategoriesProvider } from "@/components/CategoriesProvider";
import { OfflineSupport } from "@/components/OfflineSupport";
import { RecipeTimersLayer } from "@/components/RecipeTimers";
import { RecipeTimersProvider } from "@/components/RecipeTimersProvider";
import { ShoppingListOverlay } from "@/components/ShoppingListOverlay";
import { ShoppingListProvider } from "@/components/ShoppingListProvider";
import { SideNav } from "@/components/SideNav";
import { SyncStatus } from "@/components/SyncStatus";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ShoppingListProvider>
      <CalendarProvider>
        <CategoriesProvider>
          <RecipeTimersProvider>
            <div className="lg:flex">
              <SideNav />
              <div className="mx-auto min-h-dvh w-full max-w-lg pb-[calc(var(--tabbar-h)+2rem)] lg:mx-0 lg:max-w-none lg:flex-1 lg:pb-0">
                <SyncStatus />
                {children}
              </div>
            </div>
            <BottomNav />
            <CalendarOverlay />
            <ShoppingListOverlay />
            <RecipeTimersLayer />
            <OfflineSupport />
          </RecipeTimersProvider>
        </CategoriesProvider>
      </CalendarProvider>
    </ShoppingListProvider>
  );
}
