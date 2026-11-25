"""Normalized community reading, event, resource and report workflows."""
from __future__ import annotations

from datetime import datetime
from uuid import uuid4
from urllib.parse import urlparse
from werkzeug.utils import secure_filename
from flask import Blueprint, request
from common.auth.user import current_user
from common.middleware.auth import login_required
from common.middleware.role import roles
from common.responses import api_response, error_response
from extensions import sb

bp = Blueprint('normalized_community_api', __name__)
BUCKET = 'mentoring-files'
MAX_FILE = 10 * 1024 * 1024
ALLOWED_MIME = {'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
EXT_MIME = {'.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}

def _event_link(link):
    if not isinstance(link, str):
        return False
    try:
        parsed = urlparse(link)
        host = parsed.hostname
    except ValueError:
        return False
    if parsed.scheme not in {'http', 'https'} or not host or parsed.username or parsed.password:
        return False
    host = host.rstrip('.')
    reserved = {'example.com', 'example.net', 'example.org'}
    return not any(host == domain or host.endswith('.' + domain) for domain in reserved) and not host.endswith(('.example', '.invalid', '.test'))


def _visible_messages(community_id):
    return sb.table('community_messages').select('id').eq('community_id', str(community_id)).is_('removed_at', 'null')


def _community(cid):
    rows = sb.table('communities').select('*').eq('id', str(cid)).eq('is_archived', False).limit(1).execute().data or []
    return rows[0] if rows else None


def _member(cid, uid):
    rows = sb.table('community_members').select('*').eq('community_id', str(cid)).eq('user_id', uid).eq('status', 'active').limit(1).execute().data or []
    return rows[0] if rows else None


def _can_read(cid, user):
    community = _community(cid)
    if not community: return None, None
    member = _member(cid, user['id'])
    if community.get('visibility') == 'private' and not member and user.get('role') != 'admin': return community, None
    return community, member


@bp.get('/api/communities/<uuid:community_id>/members')
@login_required
def community_members(community_id):
    user = current_user(); community, member = _can_read(community_id, user)
    if not community: return error_response('Community not found', 404)
    if community.get('visibility') == 'private' and not member and user.get('role') != 'admin': return error_response('Community membership required', 403)
    try: page=max(1,int(request.args.get('page',1))); size=min(100,max(1,int(request.args.get('page_size',20))))
    except ValueError: return error_response('page and page_size must be integers',400)
    result=sb.table('community_members').select('id,user_id,role,status,joined_at,user_profiles!inner(id,name,email,role,avatar_url)',count='exact').eq('community_id',str(community_id)).eq('status','active').order('joined_at').range((page-1)*size,page*size-1).execute()
    return api_response(items=result.data or [],pagination={'page':page,'page_size':size,'total':result.count or 0})


@bp.get('/api/communities/<uuid:community_id>/messages')
@login_required
def community_messages(community_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if community.get('visibility')=='private' and not member and user.get('role')!='admin': return error_response('Community membership required',403)
    try: page=max(1,int(request.args.get('page',1))); size=min(100,max(1,int(request.args.get('page_size',50))))
    except ValueError: return error_response('page and page_size must be integers',400)
    result=sb.table('community_messages').select('*, sender:user_profiles!community_messages_sender_id_fkey(id,name,role,avatar_url)',count='exact').eq('community_id',str(community_id)).is_('removed_at','null').order('created_at').order('id').range((page-1)*size,page*size-1).execute()
    rows=result.data or []
    for message in rows:
        message['replies']=sb.table('message_replies').select('*, sender:user_profiles!message_replies_sender_id_fkey(id,name,role,avatar_url)').eq('parent_message_id',message['id']).order('created_at').execute().data or []
        message['reactions']=sb.table('message_reactions').select('user_id,reaction').eq('message_id',message['id']).execute().data or []
    return api_response(items=rows,pagination={'page':page,'page_size':size,'total':result.count or 0})


@bp.get('/api/communities/<uuid:community_id>/messages/<uuid:message_id>/replies')
@login_required
def community_replies(community_id,message_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if community.get('visibility')=='private' and not member and user.get('role')!='admin': return error_response('Community membership required',403)
    parent = _visible_messages(community_id).eq('id', str(message_id)).limit(1).execute().data
    if not parent: return error_response('Message not found in this community',404)
    rows=sb.table('message_replies').select('*, sender:user_profiles!message_replies_sender_id_fkey(id,name,role,avatar_url)').eq('parent_message_id',str(message_id)).order('created_at').execute().data or []
    return api_response(items=rows,total=len(rows))


@bp.get('/api/communities/<uuid:community_id>/events')
@login_required
def community_events(community_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if community.get('visibility')=='private' and not member and user.get('role')!='admin': return error_response('Community membership required',403)
    rows=sb.table('community_events').select('*').eq('community_id',str(community_id)).order('event_date').execute().data or []
    rows = [event for event in rows if not event.get('meeting_link') or _event_link(event['meeting_link'])]
    return api_response(items=rows,total=len(rows))


@bp.get('/api/communities/<uuid:community_id>/resources')
@login_required
def community_resources(community_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if community.get('visibility')=='private' and not member and user.get('role')!='admin': return error_response('Community membership required',403)
    rows=sb.table('community_resources').select('id,community_id,title,resource_type,description,uploaded_by,created_at').eq('community_id',str(community_id)).like('storage_path',f'communities/{community_id}/resources/%').order('created_at',desc=True).execute().data or []
    return api_response(items=rows,total=len(rows))


def _can_moderate(cid,user):
    if user.get('role')=='admin': return True
    member=_member(cid,user['id'])
    return bool(member and member.get('role') in ('owner','admin','moderator'))


@bp.post('/api/communities/<uuid:community_id>/join')
@login_required
def join_community(community_id):
    user=current_user(); community=sb.table('communities').select('id,visibility').eq('id',str(community_id)).eq('is_archived',False).limit(1).execute().data or []
    if not community: return error_response('Community not found',404)
    existing=sb.table('community_members').select('*').eq('community_id',str(community_id)).eq('user_id',user['id']).limit(1).execute().data or []
    if existing:
        if existing[0]['status']=='banned': return error_response('You cannot join this community',403)
        if existing[0]['status']=='active': return api_response({'joined':True,'membership':existing[0]})
        return api_response({'joined':False,'pending':True,'membership':existing[0]},status=202)
    status='active' if community[0]['visibility']=='public' else 'pending'
    result=sb.table('community_members').insert({'community_id':str(community_id),'user_id':user['id'],'role':'member','status':status}).execute().data or []
    return api_response({'joined':status=='active','pending':status=='pending','membership':result[0] if result else {}},status=201)


@bp.post('/api/communities/<uuid:community_id>/leave')
@login_required
def leave_community(community_id):
    user=current_user(); member=_member(community_id,user['id'])
    if not member: return error_response('Community membership not found',404)
    if member.get('role')=='owner': return error_response('Community owners cannot leave before transferring ownership',409)
    sb.table('community_members').delete().eq('id',member['id']).execute()
    return api_response({'left':True})


@bp.post('/api/communities/<uuid:community_id>/messages')
@login_required
def send_community_message(community_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if not member or member.get('status')!='active': return error_response('Active community membership required to post',403)
    body=request.get_json(silent=True) or {}; content=body.get('content')
    if not isinstance(content,str) or not content.strip() or len(content)>10000: return error_response('content must be non-empty text of at most 10000 characters',400)
    reply_to_id=body.get('reply_to_id')
    if reply_to_id:
        parent = _visible_messages(community_id).eq('id', str(reply_to_id)).limit(1).execute().data
        if not parent: return error_response('Parent message not found in this community',404)
        reply=sb.table('message_replies').insert({'parent_message_id':str(reply_to_id),'sender_id':user['id'],'sender_name':user['name'],'content':content.strip()}).execute().data or []
        return api_response({'reply':reply[0] if reply else {}},status=201)
    result=sb.table('community_messages').insert({'community_id':str(community_id),'sender_id':user['id'],'sender_name':user['name'],'content':content.strip()}).execute().data or []
    return api_response({'message':result[0] if result else {}},status=201)


@bp.post('/api/communities/<uuid:community_id>/messages/<uuid:message_id>/reaction')
@login_required
def toggle_community_reaction(community_id,message_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if not member: return error_response('Community membership required',403)
    body=request.get_json(silent=True) or {}; reaction=body.get('reaction')
    if not isinstance(reaction,str) or not reaction.strip() or len(reaction)>32: return error_response('Invalid reaction',400)
    parent = _visible_messages(community_id).eq('id', str(message_id)).limit(1).execute().data
    if not parent: return error_response('Message not found',404)
    existing=sb.table('message_reactions').select('id').eq('message_id',str(message_id)).eq('user_id',user['id']).eq('reaction',reaction).limit(1).execute().data or []
    if existing: sb.table('message_reactions').delete().eq('id',existing[0]['id']).execute(); added=False
    else: sb.table('message_reactions').insert({'message_id':str(message_id),'user_id':user['id'],'reaction':reaction}).execute(); added=True
    return api_response({'message_id':str(message_id),'reaction':reaction,'added':added})


@bp.post('/api/communities/<uuid:community_id>/report')
@login_required
def report_community_message(community_id):
    user=current_user(); community,member=_can_read(community_id,user)
    if not community: return error_response('Community not found',404)
    if not member: return error_response('Community membership required',403)
    body=request.get_json(silent=True) or {}; reason=body.get('reason')
    if not isinstance(reason,str) or not reason.strip(): return error_response('reason is required',400)
    message_id=body.get('message_id')
    if message_id and not _visible_messages(community_id).eq('id', message_id).limit(1).execute().data:
        return error_response('Message not found', 404)
    result=sb.table('content_reports').insert({'reported_by':user['id'],'community_id':str(community_id),'message_id':message_id,'reason':reason.strip()}).execute().data or []
    return api_response({'report':result[0] if result else {}},status=201)


@bp.post('/api/communities/<uuid:community_id>/events')
@login_required
def create_community_event(community_id):
    user=current_user(); community=_community(community_id)
    if not community: return error_response('Community not found',404)
    if not _can_moderate(community_id,user): return error_response('Community moderator access required',403)
    body=request.get_json(silent=True) or {}; title=body.get('title'); event_date=body.get('event_date')
    if not isinstance(title,str) or not title.strip() or not isinstance(event_date,str): return error_response('title and event_date are required',400)
    try: datetime.fromisoformat(event_date.replace('Z','+00:00'))
    except ValueError: return error_response('event_date must be ISO 8601',400)
    link=(body.get('meeting_link') or '').strip() or None
    if link is not None and not _event_link(link):
        return error_response('Enter a valid HTTP(S) meeting link', 400)
    duration=body.get('duration_minutes')
    if duration is not None and (not isinstance(duration,int) or not 5<=duration<=1440): return error_response('duration_minutes must be between 5 and 1440',400)
    row={'community_id':str(community_id),'title':title.strip(),'description':body.get('description'),'event_date':event_date,'location':body.get('location'),'meeting_link':link,'host_id':user['id'],'duration_minutes':duration}
    result=sb.table('community_events').insert(row).execute().data or []
    return api_response({'event':result[0] if result else row},status=201)


@bp.post('/api/communities/<uuid:community_id>/resources')
@login_required
def upload_community_resource(community_id):
    user=current_user(); community=_community(community_id)
    if not community: return error_response('Community not found',404)
    if not _can_moderate(community_id,user): return error_response('Community moderator access required',403)
    file=request.files.get('file'); title=(request.form.get('title') or '').strip()
    if not file or not file.filename or not title: return error_response('file and title are required',400)
    name=secure_filename(file.filename)
    if not name or EXT_MIME.get('.' + name.rsplit('.',1)[-1].lower()) != file.mimetype or file.mimetype not in ALLOWED_MIME: return error_response('Unsupported file type',400)
    data=file.read(MAX_FILE+1)
    if not data or len(data)>MAX_FILE: return error_response('File must be between 1 byte and 10 MB',400)
    if file.mimetype=='application/pdf' and not data.startswith(b'%PDF-'): return error_response('File content does not match its type',400)
    if file.mimetype=='image/png' and not data.startswith(b'\x89PNG\r\n\x1a\n'): return error_response('File content does not match its type',400)
    if file.mimetype=='image/jpeg' and not data.startswith(b'\xff\xd8\xff'): return error_response('File content does not match its type',400)
    if file.mimetype=='image/webp' and not (data.startswith(b'RIFF') and data[8:12]==b'WEBP'): return error_response('File content does not match its type',400)
    path=f'communities/{community_id}/resources/{uuid4()}/{name}'
    try:
        sb.storage.from_(BUCKET).upload(path,data,file_options={'content-type':file.mimetype,'upsert':'false'})
        row={'community_id':str(community_id),'title':title,'resource_type':'file','url':path,'storage_path':path,'description':request.form.get('description'),'uploaded_by':user['id']}
        created=sb.table('community_resources').insert(row).execute().data or []
    except Exception:
        try: sb.storage.from_(BUCKET).remove([path])
        except Exception: pass
        return error_response('Unable to store community resource',503)
    return api_response({'resource':created[0] if created else row},status=201)


@bp.get('/api/community-resources/<uuid:resource_id>/download')
@login_required
def download_community_resource(resource_id):
    rows=sb.table('community_resources').select('*').eq('id',str(resource_id)).limit(1).execute().data or []
    if not rows: return error_response('Resource not found',404)
    resource=rows[0]; user=current_user(); community,member=_can_read(resource['community_id'],user)
    if not community: return error_response('Resource not found',404)
    if community.get('visibility')=='private' and not member and user.get('role')!='admin': return error_response('Community membership required',403)
    path=resource.get('storage_path')
    if not path or not path.startswith(f"communities/{resource['community_id']}/resources/"):
        return error_response('Resource file is unavailable', 404)
    try:
        result = sb.storage.from_(BUCKET).create_signed_url(path, 60, {'download': True})
        url = result.get('signedURL') or result.get('signedUrl')
        if not url:
            raise ValueError
    except Exception:
        return error_response('Unable to create secure download link', 503)
    return api_response(signed_url=url, expires_in=60)


@bp.patch('/api/communities/<uuid:community_id>/reports/<uuid:report_id>')
@login_required
@roles('admin')
def moderate_report(community_id,report_id):
    user=current_user(); body=request.get_json(silent=True) or {}; raw=body.get('status')
    mapping={'pending':'Pending','reviewed':'Reviewed','resolved':'Actioned','actioned':'Actioned','rejected':'Dismissed','dismissed':'Dismissed'}
    status=mapping.get(str(raw or '').lower())
    if not status: return error_response('status must be pending, reviewed, resolved or rejected',400)
    note=body.get('resolution_note')
    if note is not None and (not isinstance(note,str) or len(note)>4000): return error_response('resolution_note must be text of at most 4000 characters',400)
    existing=sb.table('content_reports').select('id').eq('id',str(report_id)).eq('community_id',str(community_id)).limit(1).execute().data or []
    if not existing: return error_response('Report not found in this community',404)
    values={'status':status,'reviewed_by':user['id'],'resolution_note':(note or '').strip() or None}
    result=sb.table('content_reports').update(values).eq('id',str(report_id)).execute().data or []
    from common.audit import record_audit
    record_audit(user['id'],'community_report.moderated','content_report',str(report_id),{'status':status,'community_id':str(community_id)})
    return api_response({'report':result[0] if result else {**existing[0],**values}})


@bp.delete('/api/communities/<uuid:community_id>/reports/<uuid:report_id>/message')
@login_required
@roles('admin')
def remove_reported_message(community_id, report_id):
    body = request.get_json(silent=True) or {}
    note = body.get('resolution_note', '') if isinstance(body, dict) else None
    if not isinstance(note, str) or len(note) > 4000:
        return error_response('resolution_note must be text of at most 4000 characters', 400)
    report = sb.rpc('remove_reported_community_message', {
        'p_community_id': str(community_id),
        'p_report_id': str(report_id),
        'p_actor_id': current_user()['id'],
        'p_note': note.strip() or None,
    }).execute().data
    if not report:
        return error_response('Reported message not found', 404)
    return api_response(report=report)


