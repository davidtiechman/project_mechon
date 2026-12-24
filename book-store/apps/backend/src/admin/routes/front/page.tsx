import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BookOpen } from "@medusajs/icons"
import { Button, Container, Heading, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { contentApi } from "../../lib/content-api"

const destinations = ["home", "pages", "brands", "articles", "advertisements", "banners", "navigation", "faq", "footer", "catalog", "installments", "seo", "settings"]

const SiteContentDashboard = () => {
  const { t, i18n } = useTranslation()
  const [refreshing, setRefreshing] = useState(false)
  async function refresh() {
    setRefreshing(true)
    try {
      await contentApi("/revalidate", { method: "POST", body: "{}" })
      toast.success("מטמון האתר רוענן")
    } catch {
      toast.error("רענון האתר נכשל. בדקו את הגדרות החיבור.")
    } finally {
      setRefreshing(false)
    }
  }
  const [counts, setCounts] = useState<Record<string, number>>({})
  useEffect(() => { contentApi<{ counts: Record<string, number> }>("/dashboard").then((data) => setCounts(data.counts)).catch(() => undefined) }, [])
  return <div className="flex flex-col gap-3" dir={i18n.dir()}>
    <Container className="p-6">
      <Heading level="h1">{t("siteContent.title")}</Heading>
      <Text className="mt-2 text-ui-fg-subtle">{t("siteContent.subtitle")}</Text>
      <Button className="mt-3" variant="secondary" isLoading={refreshing} onClick={refresh}>רענן את האתר</Button>
    </Container>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {destinations.map((name) => <Link to={`/front/${name}`} key={name}>
        <Container className="h-full p-5 transition-shadow hover:shadow-elevation-card-hover">
          <div className="flex items-center justify-between">
            <Heading level="h2">{t(`siteContent.sections.${name}`)}</Heading>
            {counts[name] !== undefined && <Text size="xlarge" weight="plus">{counts[name]}</Text>}
          </div>
        </Container>
      </Link>)}
    </div>
  </div>
}

export default SiteContentDashboard

export const config = defineRouteConfig({
  label: "siteContent.menu",
  translationNs: "translation",
  icon: BookOpen,
  rank: 70,
})
