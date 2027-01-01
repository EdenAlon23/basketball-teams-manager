import { Link } from 'react-router'
import { Empty, PageHeader } from '../components/PageHeader'

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="העמוד לא נמצא" />
      <Empty title="הכדור יצא מהמגרש">
        <p className="text-muted">הקישור שגוי, או שהעמוד כבר לא קיים.</p>
        <Link to="/" className="btn btn-primary">
          לעמוד הבית
        </Link>
      </Empty>
    </>
  )
}
