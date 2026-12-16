import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { Account } from '../../domain/account/Account'
import type { JournalEditorLine } from './JournalEntryEditor'
import type { JournalEntryFormLine } from './journalEntryFormLine'
import {
  breakCoalescing,
  emptyLineHistory,
  recordChange,
  redoLines,
  undoLines,
  type LineHistory,
} from './journalLineHistory'
import { copyRows, deleteRows, insertRows, overwriteRows, selectRow, type RowSelection } from './journalRowOps'

/**
 * コピーした行。仕訳の入力欄を開き直しても、別の入力欄(ダイアログなど)へも貼り付けられるよう、画面の外(モジュール)で持つ。
 * 端末のクリップボードには書かない(行の形式を持つため)。
 */
let clipboardRows: readonly JournalEntryFormLine[] = []

/** コピーした行を空にする(テストの前後で、コピーを持ち越さないため) */
export function clearCopiedRows(): void {
  clipboardRows = []
}

/** 行操作を書き込まない入力部品(欄・選択欄・編集できる領域)のセレクタ。そこにフォーカスがあるときは、ブラウザ標準の操作を優先する */
const FIELD_SELECTOR = 'input,textarea,select,[contenteditable="true"]'

/** 行操作のキー(Ctrl+C/V・Delete・Esc)を受け付けるのは、このデータ属性を持つ部品(ハンドル・操作の帯)にフォーカスがあるときだけ */
export const ROW_OPS_ATTRIBUTE = 'data-row-ops'

export interface UseJournalRowOpsParams {
  lines: readonly JournalEditorLine[]
  onChange: (lines: JournalEditorLine[]) => void
  accountById: ReadonlyMap<number, Account>
  lockedKeys: readonly number[]
  /** false のとき、行の選択・コピー・貼り付け・削除はしない(読み取り専用・表示専用)。元に戻す・やり直すは使える */
  selectable: boolean
}

export interface JournalRowOps {
  /** 選択中の行のkey(今ある行だけ) */
  selected: ReadonlySet<number>
  /** 行を変えるときは、onChange の代わりにこれを呼ぶ(履歴に残る)。kind が同じ連続した変更は1操作にまとまる(金額の連続入力) */
  commit: (next: JournalEditorLine[], kind?: string | null) => void
  /** 別の欄へ移った・別の操作をしたとき。次の変更は新しい操作になる */
  endCoalescing: () => void
  onHandleClick: (key: number, event: MouseEvent) => void
  /** その行だけを選ぶ(すでにその行を含む選択中は何もしない)。右クリックのメニューを開くときに使う(計画Issue #411) */
  selectOnly: (key: number) => void
  copy: () => void
  pasteOverwrite: () => void
  pasteInsert: () => void
  remove: () => void
  clearSelection: () => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  canPaste: boolean
  /** 直前の操作を止めた理由(借方・貸方の最低1行など)。次の操作で消える */
  notice: string | null
  /** 行エディタの外枠の onKeyDown に渡す */
  onKeyDown: (event: KeyboardEvent) => void
}

/**
 * 仕訳の行の選択・コピー・貼り付け・削除・元に戻す・やり直す(計画Issue #397)。仕訳の行エディタと、一覧のインライン編集が共有する。
 * 状態は親が持つ行(lines/onChange)のまま、選択・コピー・履歴だけをここで持つ。親が行を外から置き換えた(初期読み込み・保存後のリセットなど)
 * ときは、履歴と選択を捨てる。アプリ全体のDBの操作履歴(取消)とは別物。
 */
export function useJournalRowOps({ lines, onChange, accountById, lockedKeys, selectable }: UseJournalRowOpsParams): JournalRowOps {
  const [selection, setSelection] = useState<RowSelection>({ selected: new Set(), anchor: null })
  const [history, setHistoryState] = useState<LineHistory>(emptyLineHistory)
  const [notice, setNotice] = useState<string | null>(null)
  const [, setClipTick] = useState(0)

  // 最新の値を、キー操作などの非同期の呼び出しから読むための参照
  const linesRef = useRef(lines)
  const historyRef = useRef(history)
  /** 最後にこの部品が親へ渡した行。これと違う行が親から来たら、外からの置き換え */
  const emittedRef = useRef<readonly JournalEditorLine[]>(lines)
  linesRef.current = lines

  const setHistory = useCallback((next: LineHistory) => {
    historyRef.current = next
    setHistoryState(next)
  }, [])

  useEffect(() => {
    if (lines === emittedRef.current) return
    emittedRef.current = lines
    setHistory(emptyLineHistory)
    setSelection({ selected: new Set(), anchor: null })
  }, [lines, setHistory])

  const emit = useCallback(
    (next: readonly JournalEditorLine[]) => {
      // 親が受け取った配列と同じ参照を記録し、親から戻ってきた行を「外からの置き換え」と見誤らないようにする(コピーしない)
      emittedRef.current = next
      onChange(next as JournalEditorLine[])
    },
    [onChange],
  )

  const commit = useCallback(
    (next: JournalEditorLine[], kind: string | null = null) => {
      setNotice(null)
      setHistory(recordChange(historyRef.current, linesRef.current, kind))
      emit(next)
    },
    [emit, setHistory],
  )

  const endCoalescing = useCallback(() => setHistory(breakCoalescing(historyRef.current)), [setHistory])

  const existing = new Set(lines.map((l) => l.key))
  const selected = new Set([...selection.selected].filter((k) => existing.has(k)))

  const onHandleClick = (key: number, event: MouseEvent) => {
    setNotice(null)
    endCoalescing()
    setSelection((prev) => selectRow(prev, linesRef.current, key, { additive: event.ctrlKey || event.metaKey, range: event.shiftKey }))
  }

  const selectOnly = (key: number) => {
    if (selected.has(key)) return
    setNotice(null)
    endCoalescing()
    setSelection({ selected: new Set([key]), anchor: key })
  }

  const copy = () => {
    if (selected.size === 0) return
    clipboardRows = copyRows(lines, selected)
    setNotice(null)
    setClipTick((n) => n + 1)
  }

  const paste = (insert: boolean) => {
    if (selected.size === 0 || clipboardRows.length === 0) return
    const params = { lines, selected, clip: clipboardRows, accountById, lockedKeys }
    const result = insert ? insertRows(params) : overwriteRows(params)
    if (result.lines === lines) return
    commit([...result.lines])
    setSelection((prev) => ({ ...prev, selected: result.selected }))
  }

  const remove = () => {
    if (selected.size === 0) return
    const result = deleteRows(lines, selected, lockedKeys)
    if (result.blocked !== null) {
      setNotice('借方・貸方には最低1行が必要です')
      return
    }
    if (result.lines === lines) return
    commit([...result.lines])
    setSelection((prev) => ({ ...prev, selected: new Set() }))
  }

  const clearSelection = () => {
    setNotice(null)
    setSelection((prev) => ({ ...prev, selected: new Set() }))
  }

  const undo = () => {
    const result = undoLines(historyRef.current, linesRef.current)
    if (result === null) return
    setNotice(null)
    setHistory(result.history)
    emit(result.lines)
  }

  const redo = () => {
    const result = redoLines(historyRef.current, linesRef.current)
    if (result === null) return
    setNotice(null)
    setHistory(result.history)
    emit(result.lines)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    // 入力欄にフォーカスがあるときは、ブラウザ標準(文字のコピー・貼り付け・削除・取り消し)を優先し、行の操作はしない
    if (target.closest(FIELD_SELECTOR) !== null) return
    const mod = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (mod && key === 'z' && !event.shiftKey) {
      event.preventDefault()
      undo()
      return
    }
    if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) {
      event.preventDefault()
      redo()
      return
    }
    if (!selectable || selected.size === 0 || target.closest(`[${ROW_OPS_ATTRIBUTE}]`) === null) return
    if (mod && key === 'c') {
      event.preventDefault()
      copy()
    } else if (mod && key === 'v') {
      event.preventDefault()
      paste(event.shiftKey)
    } else if (event.key === 'Delete') {
      event.preventDefault()
      remove()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      clearSelection()
    }
  }

  return {
    selected,
    commit,
    endCoalescing,
    onHandleClick,
    selectOnly,
    copy,
    pasteOverwrite: () => paste(false),
    pasteInsert: () => paste(true),
    remove,
    clearSelection,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    canPaste: clipboardRows.length > 0,
    notice,
    onKeyDown,
  }
}
