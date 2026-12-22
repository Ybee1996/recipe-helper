import { RecipeScreen } from "@/components/RecipeScreen";

/** The page holds no recipe data, so each one can be cached after first use. */
export function generateStaticParams() {
  return [];
}

export default async function RecipePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RecipeScreen id={decodeURIComponent(id)} />;
}
