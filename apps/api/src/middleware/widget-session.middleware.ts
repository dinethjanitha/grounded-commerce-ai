import { NextFunction, Request, Response } from 'express';
import { WidgetService } from '../modules/widget/widget.service.js';

export interface WidgetSessionRequest extends Request {
  widgetSession?: { sessionId:string;installationId:string;tenantId:string;customerId:string;identityId:string;origin:string };
}

export async function authenticateWidgetSession(req:WidgetSessionRequest,res:Response,next:NextFunction){
  try{
    const origin=req.header('Origin');
    const cookie=req.header('Cookie')?.match(/(?:^|;\s*)wws=([^;]+)/)?.[1];
    const bearer=req.header('Authorization')?.match(/^WidgetSession (wst_[A-Za-z0-9_-]+)$/)?.[1];
    if(!origin||(!bearer&&!cookie))throw new Error();
    const session=await WidgetService.resolveSession(bearer||cookie!,origin);
    req.widgetSession={sessionId:session.session_id,installationId:session.installation_id,tenantId:session.tenant_id,customerId:session.customer_id,identityId:session.identity_id,origin:session.normalized_origin};
    next();
  }catch{res.status(401).json({error:'Widget session is unavailable.'});}
}
