import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SeasonDto, SeasonRequest } from '../models/season.model';

@Injectable({ providedIn: 'root' })
export class SeasonsApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/seasons`;

  /** All seasons, oldest first. */
  list(): Observable<SeasonDto[]> {
    return this.http.get<SeasonDto[]>(this.baseUrl);
  }

  /**
   * 204 No Content when no season is active today. Observable emits
   * `null` in that case so callers can render a dedicated empty state.
   */
  current(): Observable<SeasonDto | null> {
    return this.http.get<SeasonDto | null>(`${this.baseUrl}/current`, {
      observe: 'body',
      responseType: 'json'
    });
  }

  create(req: SeasonRequest): Observable<SeasonDto> {
    return this.http.post<SeasonDto>(this.baseUrl, req);
  }

  update(id: number, req: SeasonRequest): Observable<SeasonDto> {
    return this.http.put<SeasonDto>(`${this.baseUrl}/${id}`, req);
  }
}
