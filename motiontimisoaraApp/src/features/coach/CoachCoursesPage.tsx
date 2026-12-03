import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { getMyCourses, setCourseActive } from '@/api/coach'
import { PageHeader, PageNewLink } from '@/components/page-header/PageHeader'
import { CourseListRow } from '@/components/panel-list/CourseListRow'
import { useCoursePackages } from '@/components/panel-list/useCoursePackages'
import { PanelEditAction, PanelToggleAction } from '@/components/panel-list/PanelRowActions'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusView } from '@/components/ui/status-view'
import { CoachCourseFilterBar } from './courses/CoachCourseFilterBar'
import {
  NO_FILTERS,
  filterCoachCourses,
  hasFilters,
  sportCounts,
  statusCounts,
  type CoachCourseFilters,
} from './courses/coach-course-filters'

export default function CoachCoursesPage() {
  const qc = useQueryClient()
  const [filters, setFilters] = useState<CoachCourseFilters>(NO_FILTERS)
  const {
    data: courses = [],
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['my-courses'],
    queryFn: getMyCourses,
    retry: false,
  })
  const visible = filterCoachCourses(courses, filters)
  const { packages, pending: packagesPending } = useCoursePackages(courses.map((c) => c.id))

  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => setCourseActive(id, active),
    onSuccess: (_res, { active }) => {
      void qc.invalidateQueries({ queryKey: ['my-courses'] })
      toast.success(active ? 'Cursul este activ.' : 'Cursul a fost dezactivat.')
    },
    onError: () => toast.error('Nu am putut actualiza cursul.'),
  })

  return (
    <div>
      <PageHeader title="Cursurile mele" count={courses.length}>
        <PageNewLink to="/coach/courses/new">Curs nou</PageNewLink>
      </PageHeader>

      {isLoading ? (
        <div role="status" aria-label="Se încarcă cursurile" className="grid gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : isError && courses.length === 0 ? (
        <StatusView
          state="error"
          title="Nu am putut încărca cursurile."
          text="Verifică conexiunea și încearcă din nou."
          onRetry={isFetching ? undefined : () => void refetch()}
        />
      ) : courses.length ? (
        <>
          <CoachCourseFilterBar
            filters={filters}
            statusCounts={statusCounts(courses)}
            sports={sportCounts(courses)}
            onChange={setFilters}
          />
          {visible.length ? (
            <ul className="bg-card divide-y overflow-hidden rounded-xl border">
              {visible.map((c) => (
                <CourseListRow
                  key={c.id}
                  course={c}
                  query={filters.query}
                  packages={packages[c.id]}
                  priceLoading={packagesPending}
                  actions={
                    <>
                      <Button
                        asChild
                        variant="outline"
                        className="h-touch-target min-h-touch-target lg:h-9 lg:min-h-9"
                      >
                        <Link
                          to={`/coach/attendance?curs=${encodeURIComponent(c.id)}`}
                          aria-label={`Prezență ${c.name}`}
                        >
                          <ClipboardCheck aria-hidden="true" /> Prezență
                        </Link>
                      </Button>
                      <PanelEditAction to={`/coach/courses/${c.id}/edit`} name={c.name} />
                      <PanelToggleAction
                        active={c.active}
                        name={c.name}
                        pending={toggle.isPending && toggle.variables?.id === c.id}
                        onToggle={() => toggle.mutate({ id: c.id, active: !c.active })}
                      />
                    </>
                  }
                />
              ))}
            </ul>
          ) : (
            <StatusView
              state="empty"
              title="Niciun curs pentru filtrele alese."
              text="Schimbă căutarea sau filtrele."
              action={
                hasFilters(filters) ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3 h-touch-target min-h-touch-target"
                    onClick={() => setFilters(NO_FILTERS)}
                  >
                    Șterge filtrele
                  </Button>
                ) : null
              }
            />
          )}
        </>
      ) : (
        <StatusView
          state="empty"
          title="Niciun curs încă."
          text="Cursurile pe care le creezi apar aici."
          action={
            <Button asChild variant="outline" className="mt-3 h-touch-target min-h-touch-target">
              <Link to="/coach/courses/new">Creează primul curs</Link>
            </Button>
          }
        />
      )}
    </div>
  )
}
