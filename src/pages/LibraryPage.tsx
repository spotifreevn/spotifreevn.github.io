import { LibraryList } from '../components/Sidebar'

/** The Library as a page: the phone tab, or /library on a computer. Title and "Tạo" come from the list. */
export default function LibraryPage() {
  return (
    <div className="flex min-h-full flex-col pt-16">
      <LibraryList expanded />
    </div>
  )
}
