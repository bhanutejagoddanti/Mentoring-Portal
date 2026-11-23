import { useEffect, useState } from 'react'
import { Panel, Title } from '../ui'
import { apiMentorshipHistory } from '../api'

export default function HistoryPage({ role, user }) {
  const [items,setItems]=useState([])
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    apiMentorshipHistory().then((result)=>{if(active)setItems(result?.items||[])})
      .catch((err)=>{if(active)setError(err.message||'Unable to load mentorship history')})
      .finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[user.id])
  return <>
    <Title>History</Title>
    {loading&&<p className="mb-3 text-sm text-slate-500">Loading history…</p>}
    {error&&<p role="alert" className="mb-3 text-sm text-rose-700">{error}</p>}
    <Panel title="Previous terms">
      {items.length?items.map((item)=>(
        <div key={item.id} className="border-t py-3 text-sm">
          <b>{item.term?.name||'Previous term'}</b>
          <p className="mt-1">{role==='student'?'Mentor':'Student'}: {(role==='student'?item.mentor:item.student)?.name||'Participant'} · {item.meeting_count??item.meetings?.length??0} meetings · {item.status}</p>
          <p className="mt-1 text-slate-500">{item.start_date?`Started ${new Date(item.start_date).toLocaleDateString()}`:''}{item.end_date?` · Ended ${new Date(item.end_date).toLocaleDateString()}`:''}</p>
        </div>
      )):<p className="py-3 text-sm text-slate-500">No previous mentorship terms yet.</p>}
    </Panel>
  </>
}
